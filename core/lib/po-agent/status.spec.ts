import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPoAgentStatus, resetPoAgentStatusCache } from './status';

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

const ok = (body: unknown, cacheControl?: string) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: cacheControl ? { 'cache-control': cacheControl } : {},
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('PO_AGENT_MANIFEST_URL', 'https://widget.test/manifest.json');
  vi.stubEnv('BIGCOMMERCE_STORE_HASH', 'abc123');
  vi.stubEnv('BIGCOMMERCE_CHANNEL_ID', '7');
  vi.stubEnv('BIGCOMMERCE_GRAPHQL_API_DOMAIN', 'example.test');
  resetPoAgentStatusCache();
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('getPoAgentStatus', () => {
  it('is off without calling anything while the manifest URL is unset', async () => {
    vi.stubEnv('PO_AGENT_MANIFEST_URL', '');

    await expect(getPoAgentStatus()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads enabled from the channel host status route', async () => {
    fetchMock.mockResolvedValue(ok({ enabled: true }, 'public, max-age=300'));

    await expect(getPoAgentStatus()).resolves.toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://store-abc123-7.example.test/po-agent/status/',
    );
  });

  it('returns false when the merchant switched it off', async () => {
    fetchMock.mockResolvedValue(ok({ enabled: false }, 'public, max-age=300'));

    await expect(getPoAgentStatus()).resolves.toBe(false);
  });

  it('is disabled without a store hash', async () => {
    vi.stubEnv('BIGCOMMERCE_STORE_HASH', '');

    await expect(getPoAgentStatus()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('honors max-age and refetches after it expires', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(ok({ enabled: true }, 'max-age=60')));

    await getPoAgentStatus();
    vi.advanceTimersByTime(59_000);
    await getPoAgentStatus();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2000);
    await getPoAgentStatus();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('defaults to 5 minutes when max-age is absent', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(ok({ enabled: true })));

    await getPoAgentStatus();
    vi.advanceTimersByTime(299_000);
    await getPoAgentStatus();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2000);
    await getPoAgentStatus();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses a short ttl for no-store', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(ok({ enabled: false }, 'no-store')));

    await getPoAgentStatus();
    vi.advanceTimersByTime(31_000);
    await getPoAgentStatus();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails closed on a non-200 and retries after a short ttl', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('nope', { status: 404 })));

    await expect(getPoAgentStatus()).resolves.toBe(false);
    await getPoAgentStatus();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockImplementation(() => Promise.resolve(ok({ enabled: true }, 'max-age=300')));
    vi.advanceTimersByTime(31_000);

    await expect(getPoAgentStatus()).resolves.toBe(true);
  });

  it('fails closed on bad JSON and on an unexpected shape', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(getPoAgentStatus()).resolves.toBe(false);

    resetPoAgentStatusCache();
    fetchMock.mockResolvedValueOnce(ok({ enabled: 'yes' }));
    await expect(getPoAgentStatus()).resolves.toBe(false);
  });

  it('fails closed on a network error or timeout', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

    await expect(getPoAgentStatus()).resolves.toBe(false);
  });

  it('passes a timeout signal and no credentials', async () => {
    fetchMock.mockResolvedValue(ok({ enabled: true }));

    await getPoAgentStatus();

    const init = fetchMock.mock.calls[0]?.[1];

    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.credentials).toBe('omit');
  });

  it('shares one request between concurrent callers', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(ok({ enabled: true }, 'max-age=300')));

    const results = await Promise.all([getPoAgentStatus(), getPoAgentStatus(), getPoAgentStatus()]);

    expect(results).toEqual([true, true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
