import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CloudflareKvAdapter } from './adapters/cloudflare-kv';
import { MemoryKvAdapter } from './adapters/memory';
import { UpstashKvAdapter } from './adapters/upstash';
import { RuntimeCacheAdapter } from './adapters/vercel-runtime-cache';

import { createKVAdapter, kv } from './index';

const { after } = vi.hoisted(() => ({ after: vi.fn<(task: Promise<unknown>) => void>() }));

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after,
}));

// Both of these construct a client eagerly in a field initializer, which
// throws outside their respective platforms. Stub the SDKs rather than the
// adapter modules so the real selection logic in `createKVAdapter` runs.
vi.mock('@vercel/functions', () => ({
  getCache: () => ({ get: vi.fn(), set: vi.fn() }),
}));

vi.mock('@upstash/redis', () => ({
  Redis: { fromEnv: () => ({ mget: vi.fn(), set: vi.fn() }) },
}));

const CLOUDFLARE_CONTEXT_SYMBOL = Symbol.for('__cloudflare-context__');

const fakeNamespace = () => ({
  get: vi.fn().mockResolvedValue(null),
  put: vi.fn().mockResolvedValue(undefined),
});

function bindRoutesKv(value: unknown) {
  Reflect.set(globalThis, CLOUDFLARE_CONTEXT_SYMBOL, { env: { CATALYST_ROUTES_KV: value } });
}

const UPSTASH_ENV = {
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'token',
};

beforeEach(() => {
  // Vitest inherits the ambient environment; a developer with these exported
  // locally would otherwise silently change which branch is under test.
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('UPSTASH_REDIS_REST_URL', undefined);
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', undefined);
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, CLOUDFLARE_CONTEXT_SYMBOL);
  vi.unstubAllEnvs();
});

describe('createKVAdapter', () => {
  it('picks the Cloudflare adapter when a well-shaped routes KV binding is present', async () => {
    bindRoutesKv(fakeNamespace());

    await expect(createKVAdapter()).resolves.toBeInstanceOf(CloudflareKvAdapter);
  });

  it('prefers Vercel Runtime Cache over Cloudflare KV when both look available', async () => {
    vi.stubEnv('VERCEL', '1');
    bindRoutesKv(fakeNamespace());

    await expect(createKVAdapter()).resolves.toBeInstanceOf(RuntimeCacheAdapter);
  });

  it('prefers Cloudflare KV over Upstash when both are configured', async () => {
    bindRoutesKv(fakeNamespace());
    vi.stubEnv('UPSTASH_REDIS_REST_URL', UPSTASH_ENV.UPSTASH_REDIS_REST_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', UPSTASH_ENV.UPSTASH_REDIS_REST_TOKEN);

    await expect(createKVAdapter()).resolves.toBeInstanceOf(CloudflareKvAdapter);
  });

  describe('falls through without throwing', () => {
    it('to Memory when there is no Cloudflare context (non-Cloudflare runtime)', async () => {
      await expect(createKVAdapter()).resolves.toBeInstanceOf(MemoryKvAdapter);
    });

    it('to Memory when the binding is absent from an existing Cloudflare context', async () => {
      Reflect.set(globalThis, CLOUDFLARE_CONTEXT_SYMBOL, { env: {} });

      await expect(createKVAdapter()).resolves.toBeInstanceOf(MemoryKvAdapter);
    });

    it('to Memory when the binding is a string (merchant env-var collision)', async () => {
      bindRoutesKv('a-merchant-supplied-value');

      await expect(createKVAdapter()).resolves.toBeInstanceOf(MemoryKvAdapter);
    });

    it('to Upstash when Upstash is configured and no routes KV binding exists', async () => {
      vi.stubEnv('UPSTASH_REDIS_REST_URL', UPSTASH_ENV.UPSTASH_REDIS_REST_URL);
      vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', UPSTASH_ENV.UPSTASH_REDIS_REST_TOKEN);

      await expect(createKVAdapter()).resolves.toBeInstanceOf(UpstashKvAdapter);
    });

    it('to Upstash when the binding is a string and Upstash is configured', async () => {
      bindRoutesKv('a-merchant-supplied-value');
      vi.stubEnv('UPSTASH_REDIS_REST_URL', UPSTASH_ENV.UPSTASH_REDIS_REST_URL);
      vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', UPSTASH_ENV.UPSTASH_REDIS_REST_TOKEN);

      await expect(createKVAdapter()).resolves.toBeInstanceOf(UpstashKvAdapter);
    });

    it('to Memory when only one half of the Upstash credentials is set', async () => {
      vi.stubEnv('UPSTASH_REDIS_REST_URL', UPSTASH_ENV.UPSTASH_REDIS_REST_URL);

      await expect(createKVAdapter()).resolves.toBeInstanceOf(MemoryKvAdapter);
    });
  });
});

describe('memory fallback warning', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  const loadFreshModule = async () => {
    vi.resetModules();

    return import('./index');
  };

  it('warns once per process when falling back to memory in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createKVAdapter: create } = await loadFreshModule();

    await create();
    await create();

    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain('CATALYST_ROUTES_KV');
    expect(warn.mock.calls[0]?.[0]).toContain('UPSTASH_REDIS_REST_URL');
  });

  it('does not warn outside production', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createKVAdapter: create } = await loadFreshModule();

    await create();

    expect(warn).not.toHaveBeenCalled();
  });

  it('does not warn when a shared store is configured', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', UPSTASH_ENV.UPSTASH_REDIS_REST_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', UPSTASH_ENV.UPSTASH_REDIS_REST_TOKEN);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createKVAdapter: create } = await loadFreshModule();

    await create();

    expect(warn).not.toHaveBeenCalled();
  });
});

const CLOCK_BASE_MS = 1_000_000;
const SIXTY_ONE_SECONDS = 61_000;

describe('kv', () => {
  let now = CLOCK_BASE_MS;

  const advanceBy = (ms: number) => {
    now += ms;
  };

  beforeEach(() => {
    now = CLOCK_BASE_MS;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // With no shared store configured, `createKVAdapter` falls back to an
  // in-process adapter. If both it and the L1 in front of it expired, a value
  // would vanish entirely once the window passed — and `with-routes` treats a
  // missing entry as a blocking origin fetch rather than a background refresh.
  it('keeps values past the L1 window when no shared store is configured', async () => {
    await kv.set('no-shared-store', { value: 'cached' });

    advanceBy(SIXTY_ONE_SECONDS);

    expect(await kv.get('no-shared-store')).toStrictEqual({ value: 'cached' });
  });

  it('reads back a value it just wrote', async () => {
    await kv.set('immediate', { value: 'cached' });

    expect(await kv.get('immediate')).toStrictEqual({ value: 'cached' });
  });

  it('returns null for a key it has never seen', async () => {
    expect(await kv.get('never-written')).toBeNull();
  });

  it('resolves several keys in the order requested', async () => {
    await kv.set('first', 1);
    await kv.set('second', 2);

    expect(await kv.mget('first', 'second')).toStrictEqual([1, 2]);
  });
});

describe('kv with a shared store', () => {
  let now = CLOCK_BASE_MS;

  const advanceBy = (ms: number) => {
    now += ms;
  };

  // A Cloudflare namespace holding `values`. `hold(count)` makes the next
  // `count` reads (all, by default) answer only once the returned function is
  // called, with the value they found when they were made.
  const sharedStore = (values: Record<string, unknown>) => {
    let held: Array<() => void> | undefined;
    let holdCount = 0;
    const namespace = {
      get: vi.fn<(key: string) => Promise<unknown>>((key) => {
        const value = values[key] ?? null;

        if (!held || holdCount === 0) {
          return Promise.resolve(value);
        }

        const queue = held;

        holdCount -= 1;

        return new Promise((resolve) => queue.push(() => resolve(value)));
      }),
      put: vi.fn().mockResolvedValue(undefined),
    };
    const hold = (count = Infinity) => {
      const queue: Array<() => void> = [];

      held = queue;
      holdCount = count;

      return () => {
        held = undefined;
        queue.splice(0).forEach((release) => release());
      };
    };

    return { namespace, values, hold };
  };

  const load = async (namespace: unknown) => {
    vi.resetModules();
    bindRoutesKv(namespace);

    const { kv: freshKv } = await import('./index');

    return freshKv;
  };

  // Waits for the refreshes handed to `after`.
  const settleRefreshes = () => Promise.all(after.mock.calls.map(([task]) => task));

  beforeEach(() => {
    now = CLOCK_BASE_MS;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    after.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('serves a value past 60 seconds from memory and re-reads it in the background', async () => {
    const { namespace, values } = sharedStore({ route: 'v1' });
    const store = await load(namespace);

    expect(await store.get('route')).toBe('v1');

    values.route = 'v2';
    advanceBy(61_000);

    expect(await store.get('route')).toBe('v1');
    expect(after).toHaveBeenCalledOnce();

    await settleRefreshes();

    expect(await store.get('route')).toBe('v2');
    expect(namespace.get).toHaveBeenCalledTimes(2);
  });

  it('reads nothing within 60 seconds', async () => {
    const { namespace } = sharedStore({ route: 'v1' });
    const store = await load(namespace);

    await store.get('route');
    advanceBy(59_000);
    await store.get('route');

    expect(namespace.get).toHaveBeenCalledOnce();
    expect(after).not.toHaveBeenCalled();
  });

  it('re-reads a key once while its refresh is under way', async () => {
    const { namespace, hold } = sharedStore({ route: 'v1', status: 'up' });
    const store = await load(namespace);

    await store.mget('route', 'status');
    advanceBy(61_000);

    const release = hold();

    await Promise.all([store.get('route'), store.mget('route', 'status'), store.get('route')]);

    expect(after).toHaveBeenCalledTimes(2);
    expect(namespace.get.mock.calls.slice(2).map(([key]) => key)).toEqual(['route', 'status']);

    release();
    await settleRefreshes();
  });

  it('lets a refresh the runtime cut off lapse after 30 seconds', async () => {
    const { namespace, hold } = sharedStore({ route: 'v1' });
    const store = await load(namespace);

    await store.get('route');
    advanceBy(61_000);
    hold();

    await store.get('route');
    advanceBy(29_000);
    await store.get('route');

    expect(after).toHaveBeenCalledOnce();

    advanceBy(2_000);
    await store.get('route');

    expect(after).toHaveBeenCalledTimes(2);
  });

  it('waits on the shared store once a value is 5 minutes old', async () => {
    const { namespace, values } = sharedStore({ route: 'v1' });
    const store = await load(namespace);

    await store.get('route');
    values.route = 'v2';
    advanceBy(5 * 60_000 + 1_000);

    expect(await store.get('route')).toBe('v2');
    expect(after).not.toHaveBeenCalled();
  });

  it('waits on the shared store when the refresh cannot run in the background', async () => {
    const { namespace, values } = sharedStore({ route: 'v1' });
    const store = await load(namespace);

    after.mockImplementation(() => {
      throw new Error('`after` was called outside a request scope');
    });

    await store.get('route');
    values.route = 'v2';
    advanceBy(61_000);

    expect(await store.get('route')).toBe('v2');
    expect(namespace.get).toHaveBeenCalledTimes(2);
  });

  it('treats a key the refresh finds missing as a miss, read once more', async () => {
    const { namespace, values } = sharedStore({ route: 'v1' });
    const store = await load(namespace);

    await store.get('route');
    delete values.route;
    advanceBy(61_000);

    await store.get('route');
    await settleRefreshes();

    expect(await store.get('route')).toBeNull();
    expect(after).toHaveBeenCalledOnce();
    expect(namespace.get).toHaveBeenCalledTimes(3);
  });

  it('takes a falsy value the refresh finds', async () => {
    const { namespace, values } = sharedStore({ flag: true });
    const store = await load(namespace);

    await store.get('flag');
    values.flag = false;
    advanceBy(61_000);

    expect(await store.get('flag')).toBe(true);

    await settleRefreshes();

    expect(await store.get('flag')).toBe(false);
  });

  it('keeps a value written while a refresh was reading', async () => {
    const { namespace, values, hold } = sharedStore({ route: 'v1' });
    const store = await load(namespace);

    await store.get('route');
    values.route = 'v2';
    advanceBy(61_000);

    const release = hold();

    await store.get('route');
    await store.set('route', 'v3');
    release();
    await settleRefreshes();

    expect(await store.get('route')).toBe('v3');
  });

  it('keeps a value a foreground read found while a refresh was reading', async () => {
    const { namespace, values, hold } = sharedStore({ status: 'LAUNCHED' });
    const store = await load(namespace);

    await store.get('status');
    advanceBy(61_000);

    const release = hold(1);

    await store.get('status');
    await new Promise((resolve) => setTimeout(resolve, 0));
    values.status = 'MAINTENANCE';

    expect(await store.mget('route', 'status')).toEqual([null, 'MAINTENANCE']);

    release();
    await settleRefreshes();

    expect(await store.get('status')).toBe('MAINTENANCE');
  });

  it('keeps a foreground read over a refresh it replaced, even with the clock standing still', async () => {
    const { namespace, values, hold } = sharedStore({ status: 'LAUNCHED' });
    const store = await load(namespace);
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    await store.get('status');
    advanceBy(61_000);

    const releaseFirstRefresh = hold(1);

    await store.get('status');
    await flush();
    values.status = 'MAINTENANCE';

    const releaseForeground = hold(2);
    const foreground = store.mget('route', 'status');

    await flush();
    hold(1);
    await store.get('status');
    await flush();

    releaseForeground();
    expect(await foreground).toEqual([null, 'MAINTENANCE']);

    releaseFirstRefresh();
    await after.mock.calls[0]?.[0];

    expect(await store.get('status')).toBe('MAINTENANCE');
  });

  it('keeps a value written with an expiration only that long, without refreshing it', async () => {
    const { namespace, values } = sharedStore({ token: 'v1' });
    const store = await load(namespace);

    await store.set('token', 'v1', { ex: 120 });
    advanceBy(61_000);

    expect(await store.get('token')).toBe('v1');
    expect(after).not.toHaveBeenCalled();

    values.token = 'v2';
    advanceBy(60_000);

    expect(await store.get('token')).toBe('v2');
  });

  it('never refreshes in the background over the in-process fallback store', async () => {
    Reflect.deleteProperty(globalThis, CLOUDFLARE_CONTEXT_SYMBOL);
    vi.resetModules();

    const { kv: fallbackKv } = await import('./index');

    await fallbackKv.set('route', 'v1');
    advanceBy(61_000);

    expect(await fallbackKv.get('route')).toBe('v1');
    expect(after).not.toHaveBeenCalled();
  });
});
