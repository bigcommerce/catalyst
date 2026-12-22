import { MemoryKvAdapter, SHARED_STORE_RECHECK_MS } from './adapters/memory';
import { KvAdapter, SetCommandOptions } from './types';

interface Config {
  logger?: boolean;
}

// L1 in front of whichever adapter `createKVAdapter` selects. Expires so a
// process periodically re-reads the shared store and picks up values other
// processes wrote.
const memoryKv = new MemoryKvAdapter({ ttlMs: SHARED_STORE_RECHECK_MS });

// How long the next read of a key `prefetch` found missing from the shared
// store gets null without reading the store again. Covers the rest of the
// request that prefetched it.
const PREFETCHED_MISS_MS = 10_000;

// Bounds the misses no read used, e.g. a route key for the wrong channel.
const MAX_PREFETCHED_MISSES = 1_000;

class KV<Adapter extends KvAdapter> implements KvAdapter {
  private kv?: Adapter;
  private memoryKv = memoryKv;
  // When `prefetch` found each key missing from the shared store.
  private prefetchedMisses = new Map<string, number>();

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

    const memoryValues = await this.memoryKv.mget<Data>(...keys);
    const now = performance.now();
    const inMemory = keys.every(
      (key, index) => memoryValues[index] || this.isPrefetchedMiss(key, now),
    );

    // A prefetched miss answers one read.
    keys.forEach((key) => this.prefetchedMisses.delete(key));

    if (inMemory) {
      this.logger(
        `MGET - Keys: ${keys.toString()} - Value: ${JSON.stringify(memoryValues, null, 2)}`,
      );

      return memoryValues;
    }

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

  // Reads keys from the shared store in one round and keeps them in memory, so
  // later reads in this isolate find them there. Does nothing when memory holds
  // every `required` key. `optional` keys are read only in a round that happens
  // anyway, and only the keys memory doesn't hold are read.
  async prefetch(required: string[], optional: string[] = []) {
    const keys = [...required, ...optional];
    const memoryValues = await this.memoryKv.mget(...keys);

    if (memoryValues.slice(0, required.length).every(Boolean)) {
      return;
    }

    const missing = keys.filter((_, index) => !memoryValues[index]);
    const kv = await this.getKv();
    const values = await kv.mget(...missing);
    const now = performance.now();

    this.logger(`PREFETCH - Keys: ${missing.toString()}`);

    if (this.prefetchedMisses.size >= MAX_PREFETCHED_MISSES) {
      this.prefetchedMisses.clear();
    }

    await Promise.all(
      missing.map(async (key, index) => {
        const value = values[index];

        if (value) {
          await this.memoryKv.set(key, value);
        } else {
          // Otherwise the reader would read the shared store again before
          // falling back to its origin fetch.
          this.prefetchedMisses.set(key, now);
        }
      }),
    );
  }

  async set<Data>(key: string, value: Data, opts?: SetCommandOptions) {
    const kv = await this.getKv();

    this.logger(`SET - Key: ${key} - Value: ${JSON.stringify(value, null, 2)}`);

    await Promise.all([this.memoryKv.set(key, value, opts), kv.set(key, value, opts)]);

    return value;
  }

  private isPrefetchedMiss(key: string, now: number) {
    const foundAt = this.prefetchedMisses.get(key);

    return foundAt !== undefined && now - foundAt < PREFETCHED_MISS_MS;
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
