/* eslint-disable @typescript-eslint/require-await */
import { LRUCache } from 'lru-cache';

import { KvAdapter } from '../types';

interface CacheEntry {
  value: unknown;
  storedAt: number;
  // Written with `ex`: kept exactly that long and never stale.
  fixedTtl: boolean;
}

export interface MemoryEntry {
  value: unknown;
  // Older than the adapter's `ttlMs`.
  stale: boolean;
}

// How long the L1 copy of a value is fresh before `KV.mget` re-reads the shared
// store for it. `KV.mget` skips the shared store whenever memory holds every
// requested key, so without this the short-circuit is permanent: the only thing
// left driving refreshes is the `expiryTime` callers embed in the value, which
// refetches from the origin rather than re-reading the shared store. Re-reading
// is what lets a process pick up a value another process already fetched.
//
// 60s is Workers KV's floor for `cacheTtl` on a read; matching it keeps one
// staleness window rather than one per layer. It stays inside the shortest
// window callers embed in their own values — `with-routes` stores 5 minutes for
// storefront status, 30 minutes for routes.
//
// Only applied when there is a shared store to defer to. `createKVAdapter`
// falls back to this same adapter when no shared store is configured, and there
// expiring would be actively harmful: both layers would empty together, leaving
// the caller with no cached value at all and sending it down `with-routes`'
// blocking origin fetch every 60s instead of its intended 30-minute background
// refresh.
export const SHARED_STORE_RECHECK_MS = 60_000;

// How long the L1 keeps a value. Past `SHARED_STORE_RECHECK_MS`, `KV.mget`
// serves it and re-reads the shared store in the background, so a request in a
// warm process doesn't wait on that read. Matches the Workers KV read
// `cacheTtl` (`ROUTES_READ_CACHE_TTL_SECONDS`): after a quiet spell this long,
// the next read waits on the shared store again.
export const SHARED_STORE_MAX_AGE_MS = 5 * 60_000;

// Bounds memory under key churn. Cache keys include the query string, so
// distinct keys accumulate much faster than the number of real paths suggests.
const MAX_ENTRIES = 4096;

interface MemoryKvAdapterOptions {
  // How long a value is fresh. Omit for an unbounded window: entries then leave
  // only by LRU eviction.
  ttlMs?: number;
  // How long a value is kept, fresh or stale. Defaults to `ttlMs`.
  maxAgeMs?: number;
}

export class MemoryKvAdapter implements KvAdapter {
  private kv: LRUCache<string, CacheEntry>;
  private ttlMs?: number;

  constructor({ ttlMs, maxAgeMs = ttlMs }: MemoryKvAdapterOptions = {}) {
    this.ttlMs = ttlMs;
    this.kv = new LRUCache<string, CacheEntry>({
      max: MAX_ENTRIES,
      // `lru-cache` rejects a non-positive `ttl`, so the key is omitted rather
      // than passed as 0.
      ...(maxAgeMs === undefined ? {} : { ttl: maxAgeMs }),
      // Not `allowStale`: an entry past `maxAgeMs` is gone. Staleness within it
      // is reported by `mgetEntries`, and `KV.mget` decides what to do with it.
      //
      // `ttlResolution: 0` reads the clock on every lookup rather than debouncing
      // it behind a 1ms `setTimeout`, which avoids scheduling a timer per
      // operation on runtimes where timers are tied to the request lifetime.
      ttlResolution: 0,
    });
  }

  // Fresh and stale values alike.
  async mget<Data>(...keys: string[]) {
    // `LRUCache.get` returns undefined past the TTL, so expiry is the cache's
    // job rather than a hand-rolled `expiresAt` check.
    const entries = keys.map((key) => this.kv.get(key)?.value ?? null);

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    return entries as Array<Data | null>;
  }

  // Like `mget`, and says whether each value is older than `ttlMs`. Null for a
  // key memory doesn't hold.
  async mgetEntries(...keys: string[]): Promise<Array<MemoryEntry | null>> {
    const { ttlMs } = this;
    const now = performance.now();

    return keys.map((key) => {
      const entry = this.kv.get(key);

      if (!entry) {
        return null;
      }

      return {
        value: entry.value,
        stale: ttlMs !== undefined && !entry.fixedTtl && now - entry.storedAt >= ttlMs,
      };
    });
  }

  async set<Data>(key: string, value: Data, options: { ex?: number } = {}) {
    // `ex` overrides how long this entry is kept, and it's never served stale,
    // so a refresh can't outlive it.
    this.kv.set(
      key,
      { value, storedAt: performance.now(), fixedTtl: Boolean(options.ex) },
      options.ex ? { ttl: options.ex * 1_000 } : undefined,
    );

    return value;
  }
}
