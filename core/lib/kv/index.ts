import { after } from 'next/server';

import {
  MemoryEntry,
  MemoryKvAdapter,
  SHARED_STORE_MAX_AGE_MS,
  SHARED_STORE_RECHECK_MS,
} from './adapters/memory';
import { KvAdapter, SetCommandOptions } from './types';

interface Config {
  logger?: boolean;
}

// L1 in front of whichever adapter `createKVAdapter` selects. A value older
// than `SHARED_STORE_RECHECK_MS` is re-read from the shared store, so a process
// picks up values other processes wrote. Until `SHARED_STORE_MAX_AGE_MS`, reads
// are served from memory while that happens in the background.
const memoryKv = new MemoryKvAdapter({
  ttlMs: SHARED_STORE_RECHECK_MS,
  maxAgeMs: SHARED_STORE_MAX_AGE_MS,
});

// A refresh the runtime cuts off never releases its keys, so they lapse after
// this long: Workers stops `waitUntil` work 30 seconds after the response.
const REFRESH_LEASE_MS = 30_000;

// Cut-off refreshes never release their keys, so lapsed ones are pruned once
// this many are held.
const MAX_REFRESHING = 1_000;

// One background refresh. Compared by identity: on Workers the clock stands
// still within a request, so two refreshes can share a start time.
interface RefreshClaim {
  startedAt: number;
}

// Present and truthy, as `KV.mget` has always required of a memory hit.
const hasValue = (entry: MemoryEntry | null): entry is MemoryEntry => Boolean(entry?.value);

class KV<Adapter extends KvAdapter> implements KvAdapter {
  private kv?: Adapter;
  private memoryKv = memoryKv;
  // The refresh re-reading each key from the shared store in this process.
  private refreshing = new Map<string, RefreshClaim>();

  constructor(
    private createAdapter: () => Promise<Adapter>,
    private config: Config = {},
  ) {}

  async get<Data>(key: string) {
    const [value] = await this.mget<Data>(key);

    return value ?? null;
  }

  async mget<Data>(...keys: string[]) {
    const kv = await this.getKv();

    const entries = await this.memoryKv.mgetEntries(...keys);

    if (entries.every(hasValue)) {
      const staleKeys = keys.filter((_, index) => entries[index]?.stale);

      if (staleKeys.length === 0 || this.refreshInBackground(kv, staleKeys)) {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        const memoryValues = entries.map(({ value }) => value as Data);

        this.logger(
          `MGET - Keys: ${keys.toString()} - Value: ${JSON.stringify(memoryValues, null, 2)}`,
        );

        return memoryValues;
      }
    }

    // A refresh under way started reading before this read, so it must not
    // replace what this read finds.
    keys.forEach((key) => this.refreshing.delete(key));

    const values = await kv.mget<Data>(...keys);

    this.logger(`MGET - Keys: ${keys.toString()} - Value: ${JSON.stringify(values, null, 2)}`);

    // Store the values in memory kv
    await Promise.all(
      values.map(async (value, index) => {
        const key = keys[index];

        if (!key) {
          return;
        }

        await this.memoryKv.set(key, value);
      }),
    );

    return values;
  }

  async set<Data>(key: string, value: Data, opts?: SetCommandOptions) {
    const kv = await this.getKv();

    this.logger(`SET - Key: ${key} - Value: ${JSON.stringify(value, null, 2)}`);

    // A refresh under way read the shared store before this write, so it must
    // not replace this value with what it read.
    this.refreshing.delete(key);

    await Promise.all([this.memoryKv.set(key, value, opts), kv.set(key, value, opts)]);

    return value;
  }

  // Re-reads stale keys from the shared store in the background, once at a
  // time per key in this process. Returns false when it can't run in the
  // background, so the caller reads through as it would for a miss.
  private refreshInBackground(kv: Adapter, keys: string[]): boolean {
    // The in-process fallback store answers without waiting on I/O.
    if (kv instanceof MemoryKvAdapter) {
      return false;
    }

    const now = performance.now();
    const claimed = keys.filter((key) => {
      const current = this.refreshing.get(key);

      return current === undefined || now - current.startedAt >= REFRESH_LEASE_MS;
    });

    if (claimed.length === 0) {
      return true;
    }

    const claim: RefreshClaim = { startedAt: now };
    let start: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });

    try {
      // `after` throws outside a request, e.g. at build time. The read starts
      // only once it has accepted the work.
      after(started.then(() => this.refresh(kv, claimed, claim)));
    } catch {
      return false;
    }

    if (this.refreshing.size >= MAX_REFRESHING) {
      this.refreshing.forEach(({ startedAt }, key) => {
        if (now - startedAt >= REFRESH_LEASE_MS) {
          this.refreshing.delete(key);
        }
      });
    }

    claimed.forEach((key) => this.refreshing.set(key, claim));
    start();

    return true;
  }

  private async refresh(kv: Adapter, keys: string[], claim: RefreshClaim) {
    // Still this refresh's: not written by `set` or claimed by a later refresh
    // since it started.
    const ownsKey = (key: string) => this.refreshing.get(key) === claim;

    let values: unknown[] = [];

    try {
      values = await kv.mget(...keys);

      this.logger(`REFRESH - Keys: ${keys.toString()}`);
    } catch (error) {
      this.logger(
        `REFRESH ERROR - Keys: ${keys.toString()} - Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }

    try {
      // A key the shared store has no value for, or failed to read, is a miss,
      // as it is for a read on the request path: the next read waits on the
      // shared store, and its caller fetches from the origin and writes the
      // value back. Keeping the stale value would send every later read in
      // this process back to the shared store until it aged out.
      await Promise.all(
        keys.map(async (key, index) => {
          if (ownsKey(key)) {
            await this.memoryKv.set(key, values[index] ?? null);
          }
        }),
      );
    } finally {
      keys.filter(ownsKey).forEach((key) => this.refreshing.delete(key));
    }
  }

  private async getKv() {
    if (!this.kv) {
      this.kv = await this.createAdapter();
    }

    return this.kv;
  }

  private logger(message: string) {
    if (this.config.logger) {
      // eslint-disable-next-line no-console
      console.log(`[BigCommerce] KV ${message}`);
    }
  }
}

let warnedMemoryFallback = false;

// Exported for tests: the adapter chosen here depends on ambient runtime
// state (env vars, the Cloudflare context global) that can't be observed
// through the memoized `kv` singleton below.
export async function createKVAdapter() {
  // Prioritize Runtime Cache for Vercel environments
  if (process.env.VERCEL === '1') {
    const { RuntimeCacheAdapter } = await import('./adapters/vercel-runtime-cache');

    return new RuntimeCacheAdapter();
  }

  // On BigCommerce Native Hosting (Cloudflare Workers for Platforms) each
  // project gets its own KV namespace bound as CATALYST_ROUTES_KV. Without
  // this branch we'd fall through to MemoryKvAdapter, which isn't shared
  // across edge invocations. `getRoutesKvNamespace` returns null on every
  // other runtime, so this is a no-op off Cloudflare.
  const { CloudflareKvAdapter, getRoutesKvNamespace } = await import('./adapters/cloudflare-kv');
  const routesKvNamespace = getRoutesKvNamespace();

  if (routesKvNamespace) {
    return new CloudflareKvAdapter(routesKvNamespace);
  }

  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    const { UpstashKvAdapter } = await import('./adapters/upstash');

    return new UpstashKvAdapter();
  }

  // Deliberately unbounded, unlike the L1 above. This is the fallback when no
  // shared store is configured, so there is nothing to re-read: expiring here
  // would empty both layers together and leave `with-routes` with no cached
  // value, sending every request past the window into its blocking origin
  // fetch rather than its background refresh.
  if (process.env.NODE_ENV === 'production' && !warnedMemoryFallback) {
    warnedMemoryFallback = true;

    // eslint-disable-next-line no-console
    console.warn(
      '[BigCommerce] KV: no shared store configured, so route, store status and locale lookups are cached per instance and repeat on every cold start. Deploy on Vercel (Runtime Cache), bind a Cloudflare KV namespace as CATALYST_ROUTES_KV, or set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.',
    );
  }

  return new MemoryKvAdapter();
}

const adapterInstance = new KV(createKVAdapter, {
  logger:
    (process.env.NODE_ENV !== 'production' && process.env.KV_LOGGER !== 'false') ||
    process.env.KV_LOGGER === 'true',
});

export { adapterInstance as kv };
