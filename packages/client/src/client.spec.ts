import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BigCommerceAPIError } from './api-error';
import { createClient } from './client';
import { BigCommerceGQLError } from './gql-error';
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

function rateLimitedResponse(retryAfter?: string) {
  return new Response(JSON.stringify({}), {
    status: 429,
    headers: {
      'Content-Type': 'application/json',
      ...(retryAfter !== undefined && { 'Retry-After': retryAfter }),
    },
  });
}

// Mimics undici when the connection drops while the body is being read.
function droppedBodyResponse() {
  const response = jsonResponse({});

  vi.spyOn(response, 'json').mockRejectedValue(new TypeError('terminated'));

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
      .mockResolvedValueOnce(rateLimitedResponse('2'))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const promise = client.fetch({ document: QUERY });

    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toEqual({ data: { site: {} } });
    expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
      '[BigCommerce] Retrying query GetSite after HTTP 429 (attempt 2 of 3)',
    );
  });

  it('waits until a Retry-After date before retrying a 429', async () => {
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    fetchMock
      .mockResolvedValueOnce(rateLimitedResponse('Thu, 10 Dec 2026 12:00:03 GMT'))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const promise = client.fetch({ document: QUERY });

    await vi.advanceTimersByTimeAsync(2999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(promise).resolves.toEqual({ data: { site: {} } });
  });

  it('backs off exponentially on a 429 without Retry-After', async () => {
    // Pins the jitter to its maximum so the delays are 500ms then 1000ms.
    randomSpy.mockReturnValue(1);
    fetchMock.mockImplementation(() => Promise.resolve(rateLimitedResponse()));

    const promise = client.fetch({ document: QUERY }).catch((thrown: unknown) => thrown);

    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const error = await promise;

    expect(error).toBeInstanceOf(BigCommerceAPIError);
    expect((error as BigCommerceAPIError).status).toBe(429);
  });

  it('falls back to backoff when Retry-After is malformed', async () => {
    randomSpy.mockReturnValue(0);
    fetchMock
      .mockResolvedValueOnce(rateLimitedResponse('soon'))
      .mockResolvedValueOnce(jsonResponse({ data: { site: {} } }));

    const promise = client.fetch({ document: QUERY });

    await vi.advanceTimersByTimeAsync(250);

    await expect(promise).resolves.toEqual({ data: { site: {} } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 429 whose Retry-After is too long to wait', async () => {
    fetchMock.mockResolvedValueOnce(rateLimitedResponse('30'));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect((result.error as BigCommerceAPIError).retryAfterMs).toBe(30000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('does not retry a mutation after a 429', async () => {
    fetchMock.mockResolvedValueOnce(rateLimitedResponse('1'));

    const result = await settle(client.fetch({ document: MUTATION }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 4xx', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 400));

    const result = await settle(client.fetch({ document: QUERY }));

    expect(result.error).toBeInstanceOf(BigCommerceAPIError);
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
