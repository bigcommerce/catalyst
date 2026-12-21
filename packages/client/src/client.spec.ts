import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BigCommerceAPIError, RATE_LIMITED_ERROR_DIGEST } from './api-error';
import { createClient } from './client';
import { BigCommerceGQLError } from './gql-error';
import { RetryBudget } from './retry-budget';
import { DocumentDecoration } from './types';

// The client accepts raw query strings at runtime; the cast only satisfies the typed overloads.
const QUERY = 'query GetSite { site { settings { storeName } } }' as DocumentDecoration<
  unknown,
  Record<string, never>
>;
const MUTATION =
  'mutation AddItem { cart { addCartLineItems { cart { entityId } } } }' as DocumentDecoration<
    unknown,
    Record<string, never>
  >;

const fetchMock = vi.fn<typeof fetch>();
const warnSpy = vi.spyOn(console, 'warn');
const randomSpy = vi.spyOn(Math, 'random');

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function rateLimitedResponse(headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({}), {
    status: 429,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// Mimics undici when the connection drops while the body is being read.
function droppedBodyResponse() {
  const response = jsonResponse({});

  vi.spyOn(response, 'text').mockRejectedValue(new TypeError('terminated'));

  return response;
}

const client = createClient({ storeHash: 'abc123', storefrontToken: 'token', channelId: '1' });

// Advances through the retry delays so the test doesn't wait on real timers.
async function settle<T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> {
  const settled = promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );

  await vi.runAllTimersAsync();

  return settled;
}

beforeEach(() => {
  warnSpy.mockImplementation(() => undefined);
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  warnSpy.mockReset();
  randomSpy.mockReset();
});

describe('client.fetch retries', () => {
  it('retries a query after a 502', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, 502))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result).toEqual({ value: { data: { site: {} } } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
      '[BigCommerce] Retrying query GetSite after HTTP 502 (attempt 2 of 3)',
    );
  });

  it('retries a query when the connection drops', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result).toEqual({ value: { data: { site: {} } } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
      '[BigCommerce] Retrying query GetSite after fetch failed (UND_ERR_SOCKET) (attempt 2 of 3)',
    );
  });

  it('retries a query when the body read is cut off', async () => {
    fetchMock
      .mockResolvedValueOnce(droppedBodyResponse())
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result).toEqual({ value: { data: { site: {} } } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after the retry limit', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({}, 503)));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('does not retry a mutation', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 502));

    const result = await settle(client.fetch({ document: MUTATION }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('waits out Retry-After seconds before retrying a 429', async () => {
    fetchMock
      .mockResolvedValueOnce(rateLimitedResponse({ 'Retry-After': '2' }))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const promise = client.fetch({ document: QUERY });

    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toEqual({ data: { site: {} } });
    expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
      '[BigCommerce] Retrying query GetSite after HTTP 429 (attempt 2 of 2)',
    );
  });

  it('waits until a Retry-After date before retrying a 429', async () => {
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    fetchMock
      .mockResolvedValueOnce(
        rateLimitedResponse({ 'Retry-After': 'Thu, 10 Dec 2026 12:00:03 GMT' }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const promise = client.fetch({ document: QUERY });

    await vi.advanceTimersByTimeAsync(2999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toEqual({ data: { site: {} } });
  });

  it.each([
    ['X-Rate-Limit-Time-Reset-Ms alone', { 'X-Rate-Limit-Time-Reset-Ms': '1000' }, 1000],
    [
      'Retry-After over X-Rate-Limit-Time-Reset-Ms',
      { 'Retry-After': '2', 'X-Rate-Limit-Time-Reset-Ms': '1000' },
      2000,
    ],
    [
      'X-Rate-Limit-Time-Reset-Ms when Retry-After is malformed',
      { 'Retry-After': 'soon', 'X-Rate-Limit-Time-Reset-Ms': '1000' },
      1000,
    ],
    [
      'X-Rate-Limit-Time-Reset-Ms when Retry-After is a malformed number',
      { 'Retry-After': '0.5', 'X-Rate-Limit-Time-Reset-Ms': '1000' },
      1000,
    ],
  ])('waits for %s', async (_, headers, delay) => {
    fetchMock
      .mockResolvedValueOnce(rateLimitedResponse(headers))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const promise = client.fetch({ document: QUERY });

    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toEqual({ data: { site: {} } });
  });

  it.each([
    ['no delay header', {}],
    ['a malformed Retry-After', { 'Retry-After': 'soon' }],
    ['a negative Retry-After', { 'Retry-After': '-5' }],
    ['a malformed X-Rate-Limit-Time-Reset-Ms', { 'X-Rate-Limit-Time-Reset-Ms': '-5' }],
  ])('backs off with jitter on a 429 with %s', async (_, headers) => {
    fetchMock
      .mockResolvedValueOnce(rateLimitedResponse(headers))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    // The jitter at its minimum halves the 1000ms backoff.
    randomSpy.mockReturnValue(0);

    const promise = client.fetch({ document: QUERY });

    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toEqual({ data: { site: {} } });
  });

  it('retries a 429 only once', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(rateLimitedResponse({ 'X-Rate-Limit-Time-Reset-Ms': '100' })),
    );

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect((result.error as BigCommerceAPIError).status).toBe(429);
    expect((result.error as BigCommerceAPIError).digest).toBe(RATE_LIMITED_ERROR_DIGEST);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 429 when the wait exceeds the retry budget', async () => {
    fetchMock.mockResolvedValueOnce(rateLimitedResponse({ 'Retry-After': '30' }));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect((result.error as BigCommerceAPIError).retryAfterMs).toBe(30000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('shares the retry budget across requests', async () => {
    const budget = new RetryBudget(3000);
    const budgetedClient = createClient({
      storeHash: 'abc123',
      storefrontToken: 'token',
      channelId: '1',
      getRetryBudget: () => budget,
    });

    fetchMock.mockImplementation(() =>
      Promise.resolve(rateLimitedResponse({ 'Retry-After': '2' })),
    );

    await settle(budgetedClient.fetch({ document: QUERY }));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Only 1000ms of the budget is left, so the second request can't wait 2000ms.
    const result = await settle(budgetedClient.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a mutation after a 429', async () => {
    fetchMock.mockResolvedValueOnce(rateLimitedResponse({ 'Retry-After': '1' }));

    const result = await settle(client.fetch({ document: MUTATION }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 4xx', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 400));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect((result.error as BigCommerceAPIError).digest).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('does not retry GraphQL errors', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: null, errors: [{ message: 'Bad field', path: [], locations: [] }] }),
    );

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceGQLError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('does not retry once the request is aborted', async () => {
    const controller = new AbortController();

    fetchMock.mockImplementationOnce(() => {
      controller.abort();

      return Promise.reject(new TypeError('fetch failed'));
    });

    const result = await settle(
      client.fetch({ document: QUERY, fetchOptions: { signal: controller.signal } }),
    );

    expect(result.error).toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops waiting to retry when the request is aborted during the delay', async () => {
    const controller = new AbortController();

    fetchMock.mockResolvedValueOnce(jsonResponse({}, 502));

    const settled = client
      .fetch({ document: QUERY, fetchOptions: { signal: controller.signal } })
      .then(
        () => ({ error: undefined }),
        (error: unknown) => ({ error }),
      );

    // Let the first attempt fail and the backoff start, then abort without advancing the timer.
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();

    const result = await settled;

    expect(result.error).toBeInstanceOf(DOMException);
    expect((result.error as DOMException).name).toBe('AbortError');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('client.fetch request sharing', () => {
  // Next.js extends `RequestInit` with these; the client passes them through untouched.
  const nextClient = createClient<RequestInit & { cache?: string; next?: { revalidate: number } }>({
    storeHash: 'abc123',
    storefrontToken: 'token',
    channelId: '1',
  });

  // Resolves after a delay, so concurrent callers overlap while the request is in flight.
  function delayedResponse(body: unknown, status = 200) {
    return new Promise<Response>((resolve) => {
      setTimeout(() => resolve(jsonResponse(body, status)), 100);
    });
  }

  it('shares one request between identical concurrent queries', async () => {
    fetchMock.mockImplementation(() => delayedResponse({ data: { site: { id: 1 } } }));

    const result = await settle(
      Promise.all([
        nextClient.fetch({ document: QUERY, fetchOptions: { next: { revalidate: 60 } } }),
        nextClient.fetch({ document: QUERY, fetchOptions: { next: { revalidate: 60 } } }),
      ]),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.value?.[0]).toEqual({ data: { site: { id: 1 } } });
    expect(result.value?.[1]).toEqual({ data: { site: { id: 1 } } });
    // Each caller gets its own copy, so one caller mutating its data can't affect another.
    expect(result.value?.[0]).not.toBe(result.value?.[1]);
  });

  it('shares a failed request with every caller waiting on it', async () => {
    fetchMock.mockImplementation(() => delayedResponse({}, 400));

    const results = await Promise.all([
      settle(nextClient.fetch({ document: QUERY })),
      settle(nextClient.fetch({ document: QUERY })),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(results[0].error).toBeInstanceOf(BigCommerceAPIError);
    expect(results[1].error).toBeInstanceOf(BigCommerceAPIError);
  });

  it('shares the retry when callers back off together', async () => {
    fetchMock
      .mockImplementationOnce(() => delayedResponse({}, 502))
      .mockImplementationOnce(() => delayedResponse({ data: { site: {} } }));

    const result = await settle(
      Promise.all([nextClient.fetch({ document: QUERY }), nextClient.fetch({ document: QUERY })]),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.value).toEqual([{ data: { site: {} } }, { data: { site: {} } }]);
  });

  it('retries within the retry budget of each caller', async () => {
    const budgets = [new RetryBudget(0), new RetryBudget()];
    const budgetedClient = createClient({
      storeHash: 'abc123',
      storefrontToken: 'token',
      channelId: '1',
      getRetryBudget: () => budgets.shift() ?? new RetryBudget(),
    });

    fetchMock
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve(rateLimitedResponse({ 'Retry-After': '1' })), 100);
          }),
      )
      .mockImplementationOnce(() => delayedResponse({ data: { site: {} } }));

    const results = await Promise.all([
      settle(budgetedClient.fetch({ document: QUERY })),
      settle(budgetedClient.fetch({ document: QUERY })),
    ]);

    // The first caller has no budget left to wait out the 429; the second still does.
    expect((results[0].error as BigCommerceAPIError).status).toBe(429);
    expect(results[1].value).toEqual({ data: { site: {} } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends a new request once the shared one has settled', async () => {
    fetchMock.mockImplementation(() => delayedResponse({ data: { site: {} } }));

    await settle(nextClient.fetch({ document: QUERY }));
    await settle(nextClient.fetch({ document: QUERY }));

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['mutations', { document: MUTATION }],
    ['queries with a customer access token', { document: QUERY, customerAccessToken: 'cat' }],
    ['uncached queries', { document: QUERY, fetchOptions: { cache: 'no-store' } }],
    [
      'queries that revalidate every request',
      { document: QUERY, fetchOptions: { next: { revalidate: 0 } } },
    ],
    [
      'queries with a body that is not a string',
      { document: QUERY, fetchOptions: { body: new Blob(['{}']) } },
    ],
    [
      'queries with a signal',
      { document: QUERY, fetchOptions: { signal: new AbortController().signal } },
    ],
  ])('does not share %s', async (_, config) => {
    fetchMock.mockImplementation(() => delayedResponse({ data: { site: {} } }));

    await settle(Promise.all([nextClient.fetch(config), nextClient.fetch(config)]));

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not share queries with different cache options', async () => {
    fetchMock.mockImplementation(() => delayedResponse({ data: { site: {} } }));

    await settle(
      Promise.all([
        nextClient.fetch({ document: QUERY, fetchOptions: { next: { revalidate: 60 } } }),
        nextClient.fetch({ document: QUERY, fetchOptions: { next: { revalidate: 3600 } } }),
      ]),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
