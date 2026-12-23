import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MemoryKvAdapter, SHARED_STORE_MAX_AGE_MS, SHARED_STORE_RECHECK_MS } from './memory';

describe('MemoryKvAdapter', () => {
  // `lru-cache` captures a reference to `performance` at module load. Vitest's
  // fake timers replace the global with a new object that reference never sees,
  // so the cache's clock has to be moved by stubbing the method in place.
  // `lru-cache` records an entry's start time as `perf.now()` and treats a
  // recorded start of exactly 0 as "no TTL set", so the clock must not start at
  // zero — expiry would be silently disabled and every assertion below would
  // pass regardless.
  const CLOCK_BASE_MS = 1_000_000;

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

  it('returns what was set', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await adapter.set('key', { hello: 'world' });

    expect(await adapter.mget('key')).toStrictEqual([{ hello: 'world' }]);
  });

  it('returns null for keys it has never seen', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    expect(await adapter.mget('missing')).toStrictEqual([null]);
  });

  it('preserves key order across a mixed hit/miss batch', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await adapter.set('b', 'second');

    expect(await adapter.mget('a', 'b', 'c')).toStrictEqual([null, 'second', null]);
  });

  // `KV.mget` writes shared-store misses back into memory, so a cached null
  // must survive the round trip.
  it('stores a null value without losing the entry', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await adapter.set('key', null);

    expect(await adapter.mget('key')).toStrictEqual([null]);
  });

  // `KV.mget` skips the shared store while memory holds every requested key,
  // so expiry is what lets a process observe another process's writes.
  it('expires entries so reads fall through to the shared store', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await adapter.set('key', 'cached');

    advanceBy(59_000);
    expect(await adapter.mget('key')).toStrictEqual(['cached']);

    advanceBy(2_000);
    expect(await adapter.mget('key')).toStrictEqual([null]);
  });

  // Inside `with-routes`' shortest window (5 minutes for storefront status).
  it('expires well within the shortest caller freshness window', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await adapter.set('key', 'cached');

    advanceBy(1000 * 60 * 5);

    expect(await adapter.mget('key')).toStrictEqual([null]);
  });

  it('lets an explicit ex override the configured window', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await adapter.set('key', 'cached', { ex: 300 });

    advanceBy(120_000);
    expect(await adapter.mget('key')).toStrictEqual(['cached']);

    advanceBy(181_000);
    expect(await adapter.mget('key')).toStrictEqual([null]);
  });

  it('refreshes the window when a key is written again', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await adapter.set('key', 'first');
    advanceBy(50_000);

    await adapter.set('key', 'second');
    advanceBy(50_000);

    expect(await adapter.mget('key')).toStrictEqual(['second']);
  });

  // Keys include the query string, so distinct keys accumulate quickly.
  // `createKVAdapter` falls back to this adapter when no shared store is
  // configured. Expiring there would empty both layers at once and leave
  // `with-routes` with no cached value, turning its background refresh into a
  // blocking origin fetch on the request path.
  it('never expires when constructed without a window', async () => {
    const adapter = new MemoryKvAdapter();

    await adapter.set('key', 'cached');

    advanceBy(1000 * 60 * 60);

    expect(await adapter.mget('key')).toStrictEqual(['cached']);
  });

  it('still honours an explicit ex when constructed without a window', async () => {
    const adapter = new MemoryKvAdapter();

    await adapter.set('key', 'cached', { ex: 60 });

    advanceBy(61_000);

    expect(await adapter.mget('key')).toStrictEqual([null]);
  });

  describe('with a max age', () => {
    const adapter = () =>
      new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS, maxAgeMs: SHARED_STORE_MAX_AGE_MS });

    it('reports a value as stale past ttlMs and keeps serving it', async () => {
      const memory = adapter();

      await memory.set('key', 'cached');

      advanceBy(59_000);
      expect(await memory.mgetEntries('key')).toStrictEqual([{ value: 'cached', stale: false }]);

      advanceBy(2_000);
      expect(await memory.mgetEntries('key')).toStrictEqual([{ value: 'cached', stale: true }]);
      expect(await memory.mget('key')).toStrictEqual(['cached']);
    });

    it('drops a value past maxAgeMs', async () => {
      const memory = adapter();

      await memory.set('key', 'cached');

      advanceBy(SHARED_STORE_MAX_AGE_MS - 1_000);
      expect(await memory.mget('key')).toStrictEqual(['cached']);

      advanceBy(2_000);
      expect(await memory.mgetEntries('key')).toStrictEqual([null]);
      expect(await memory.mget('key')).toStrictEqual([null]);
    });

    it('never reports a value written with ex as stale, and drops it at ex', async () => {
      const memory = adapter();

      await memory.set('key', 'cached', { ex: 120 });

      advanceBy(61_000);
      expect(await memory.mgetEntries('key')).toStrictEqual([{ value: 'cached', stale: false }]);

      advanceBy(60_000);
      expect(await memory.mgetEntries('key')).toStrictEqual([null]);
    });

    it('makes a value fresh again when it is written again', async () => {
      const memory = adapter();

      await memory.set('key', 'first');
      advanceBy(61_000);
      await memory.set('key', 'second');

      expect(await memory.mgetEntries('key')).toStrictEqual([{ value: 'second', stale: false }]);
    });
  });

  it('never reports a value as stale without a window', async () => {
    const memory = new MemoryKvAdapter();

    await memory.set('key', 'cached');
    advanceBy(1000 * 60 * 60);

    expect(await memory.mgetEntries('key')).toStrictEqual([{ value: 'cached', stale: false }]);
  });

  it('evicts least-recently-used entries beyond its capacity', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await Promise.all(Array.from({ length: 4097 }, async (_, i) => adapter.set(`key-${i}`, i)));

    expect(await adapter.mget('key-0')).toStrictEqual([null]);
    expect(await adapter.mget('key-4096')).toStrictEqual([4096]);
  });

  it('holds well beyond the 500 entries it previously capped at', async () => {
    const adapter = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

    await Promise.all(Array.from({ length: 2000 }, async (_, i) => adapter.set(`key-${i}`, i)));

    expect(await adapter.mget('key-0', 'key-1999')).toStrictEqual([0, 1999]);
  });
});
