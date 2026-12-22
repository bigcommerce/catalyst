import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import config from '../../templates/open-next.config';

// Fails if an OpenNext upgrade changes the internals the template relies on.
// Runs as Next 15, where declaring `cachePurge` skips tag checks by default.
// The template declares none, so OpenNext sees `cdnInvalidation: 'dummy'`.
vi.hoisted(() => {
  Reflect.set(globalThis, 'nextVersion', '15.5.28');
  Reflect.set(globalThis, 'openNextConfig', {
    default: { override: { cdnInvalidation: 'dummy' } },
  });
});

interface StoredEntry {
  body: string;
  headers: Headers;
}

class FakeCache {
  entries = new Map<string, StoredEntry>();

  async put(request: string, response: Response) {
    this.entries.set(request, {
      body: await response.text(),
      headers: new Headers(response.headers),
    });
  }

  match(request: string) {
    const entry = this.entries.get(request);

    return Promise.resolve(
      entry ? new Response(entry.body, { headers: entry.headers }) : undefined,
    );
  }

  delete(request: string) {
    return Promise.resolve(this.entries.delete(request));
  }
}

const namedCaches = new Map<string, FakeCache>();
const r2 = new Map<string, string>();
let pending: Array<Promise<unknown>> = [];

const bucket = {
  get: (key: string) => {
    const value = r2.get(key);

    return Promise.resolve(
      value === undefined
        ? null
        : { json: () => Promise.resolve(JSON.parse(value)), uploaded: new Date() },
    );
  },
  put: (key: string, value: string) => {
    r2.set(key, value);

    return Promise.resolve();
  },
  delete: (key: string) => {
    r2.delete(key);

    return Promise.resolve();
  },
};

const tagShards = {
  idFromName: (name: string) => name,
  get: () => ({
    getTagData: (tags: string[]) =>
      Promise.resolve(
        Object.fromEntries(
          tags.map((tag) => [tag, { revalidatedAt: 5, stale: null, expire: null }]),
        ),
      ),
    writeTags: () => Promise.resolve(),
  }),
};

vi.stubGlobal('caches', {
  open: (name: string) => {
    const cache = namedCaches.get(name) ?? new FakeCache();

    namedCaches.set(name, cache);

    return Promise.resolve(cache);
  },
});

function startRequest() {
  pending = [];

  const requestCache = new Map<string, Map<unknown, unknown>>();

  vi.stubGlobal('__openNextAls', {
    getStore: () => ({
      requestCache: {
        getOrCreate: (key: string) => {
          const map = requestCache.get(key) ?? new Map<unknown, unknown>();

          requestCache.set(key, map);

          return map;
        },
      },
    }),
  });

  Reflect.set(globalThis, Symbol.for('__cloudflare-context__'), {
    env: { NEXT_INC_CACHE_R2_BUCKET: bucket, NEXT_TAG_CACHE_DO_SHARDED: tagShards },
    ctx: { waitUntil: (promise: Promise<unknown>) => pending.push(promise) },
    cf: {},
  });
}

interface IncrementalCache {
  get(key: string, cacheType: string): Promise<{ shouldBypassTagCache?: boolean } | null>;
  set(key: string, value: unknown, cacheType: string): Promise<void>;
}

interface TagCache {
  hasBeenRevalidated(tags: string[], lastModified: number): Promise<boolean>;
  writeTags(tags: Array<{ tag: string }>): Promise<void>;
}

// OpenNext resolves each override lazily; call the resolver like it does.
function resolveOverride(value: unknown): Promise<unknown> {
  const resolved: unknown =
    typeof value === 'function' ? Reflect.apply(value, undefined, []) : value;

  return Promise.resolve(resolved);
}

async function overrides() {
  const { override } = config.default;

  return {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    incrementalCache: (await resolveOverride(override?.incrementalCache)) as IncrementalCache,
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    tagCache: (await resolveOverride(override?.tagCache)) as TagCache,
  };
}

const REFRESHED = 'sharded-do-tag-cache-refreshed';

const tagHeaders = (name: string) =>
  [...(namedCaches.get(name)?.entries.values() ?? [])].map((entry) => ({
    tags: entry.headers.get('cache-tag'),
    ttl: entry.headers.get('cache-control'),
  }));

const refreshTimes = (name: string) =>
  [...(namedCaches.get(name)?.entries.values() ?? [])].map((entry) =>
    Number(entry.headers.get('x-catalyst-refresh-at')),
  );

type TagData = Record<string, { revalidatedAt: number; stale: null; expire: null }>;

// A shard whose tags all report `revalidatedAt()`.
function trackedShard(revalidatedAt: () => number) {
  const getTagData = vi.fn<(tags: string[]) => Promise<TagData>>((tags) =>
    Promise.resolve(
      Object.fromEntries(
        tags.map((tag) => [tag, { revalidatedAt: revalidatedAt(), stale: null, expire: null }]),
      ),
    ),
  );

  vi.spyOn(tagShards, 'get').mockReturnValue({ getTagData, writeTags: () => Promise.resolve() });

  return getTagData;
}

// `tag-cache.json`'s default.
const REFRESH_MS = 30 * 1000;

describe('open-next.config template', () => {
  beforeEach(() => {
    namedCaches.forEach((cache) => cache.entries.clear());
    r2.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('checks tags on every regional hit', async () => {
    const { incrementalCache } = await overrides();
    const entry = { kind: 'FETCH', data: { body: 'x' }, revalidate: 60, tags: ['product'] };

    // What the hoisted `openNextConfig` assumes.
    expect(config.default.override?.cdnInvalidation).toBe('dummy');

    startRequest();
    await incrementalCache.set('plain', entry, 'fetch');

    expect((await incrementalCache.get('plain', 'fetch'))?.shouldBypassTagCache).toBe(false);
  });

  it('keeps regional tag entries for an hour, outside OpenNext’s cache', async () => {
    const { tagCache } = await overrides();
    const now = Date.now();

    vi.spyOn(Date, 'now').mockReturnValue(now);

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);

    expect(tagHeaders(REFRESHED)).toEqual([{ tags: 'product', ttl: 'max-age=3600' }]);
    expect(refreshTimes(REFRESHED)).toEqual([now + REFRESH_MS]);
    // A build without the refresh reads OpenNext's cache, so nothing long-lived goes there.
    expect(tagHeaders('sharded-do-tag-cache')).toEqual([]);
  });

  it('clears a regional tag entry when the tag is written', async () => {
    const { tagCache } = await overrides();

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);
    await tagCache.writeTags([{ tag: 'product' }]);

    expect(tagHeaders(REFRESHED)).toEqual([]);
  });

  it('serves a tag entry past its refresh time and refreshes it in the background', async () => {
    const { tagCache } = await overrides();
    let now = Date.now();
    let revalidatedAt = 5;

    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const getTagData = trackedShard(() => revalidatedAt);

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);

    // Revalidated in another data center, so nothing clears this one's entry.
    revalidatedAt = 20;
    now += REFRESH_MS + 1;
    getTagData.mockClear();
    startRequest();

    // Answered from the regional entry, without waiting on the Durable Object.
    await expect(tagCache.hasBeenRevalidated(['product'], 10)).resolves.toBe(false);
    await Promise.all(pending);

    expect(getTagData).toHaveBeenCalledTimes(1);
    expect(refreshTimes(REFRESHED)).toEqual([now + REFRESH_MS]);

    startRequest();

    await expect(tagCache.hasBeenRevalidated(['product'], 10)).resolves.toBe(true);
  });

  it('does not refresh a tag entry before its refresh time', async () => {
    const { tagCache } = await overrides();
    let now = Date.now();

    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const getTagData = trackedShard(() => 5);

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);
    now += REFRESH_MS - 1;
    getTagData.mockClear();
    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);

    expect(getTagData).not.toHaveBeenCalled();
  });

  it('refreshes a tag entry once across concurrent requests', async () => {
    const { tagCache } = await overrides();
    let now = Date.now();

    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const getTagData = trackedShard(() => 5);

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);
    now += REFRESH_MS + 1;
    getTagData.mockClear();

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);

    const firstRequest = pending;

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all([...firstRequest, ...pending]);

    expect(getTagData).toHaveBeenCalledTimes(1);
  });

  it('refreshes at most 100 tags per Durable Object read', async () => {
    const { tagCache } = await overrides();
    let now = Date.now();
    // Over 100 tags for at least one of the 4 shards.
    const tags = Array.from({ length: 500 }, (_, i) => `tag-${i}`);

    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const getTagData = trackedShard(() => 5);

    startRequest();
    await tagCache.hasBeenRevalidated(tags, 10);
    await Promise.all(pending);
    now += REFRESH_MS + 1;
    getTagData.mockClear();
    startRequest();
    await tagCache.hasBeenRevalidated(tags, 10);
    await Promise.all(pending);

    const reads = getTagData.mock.calls.map(([read]) => read);

    expect(reads.every((read) => read.length <= 100)).toBe(true);
    expect(reads.flat().sort()).toEqual([...tags].sort());
  });

  it('refreshes a tag entry again once a cut-off refresh lapses', async () => {
    const { tagCache } = await overrides();
    let now = Date.now();
    let release: (data: TagData) => void = () => undefined;

    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const getTagData = trackedShard(() => 5);

    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);
    now += REFRESH_MS + 1;
    getTagData.mockClear();
    // Like a refresh `waitUntil` cut off: its read never settles.
    getTagData.mockImplementationOnce(
      () =>
        new Promise<TagData>((resolve) => {
          release = resolve;
        }),
    );
    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);

    const cutOff = pending;

    // Lets the refresh start its read.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    now += 29_000;
    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);

    expect(getTagData).toHaveBeenCalledTimes(1);

    now += 2_000;
    startRequest();
    await tagCache.hasBeenRevalidated(['product'], 10);
    await Promise.all(pending);

    expect(getTagData).toHaveBeenCalledTimes(2);

    release({});
    await Promise.all(cutOff);
  });

  it('keeps a refresh running until every shard settles', async () => {
    const { tagCache } = await overrides();
    let now = Date.now();
    let release: () => void = () => undefined;
    let settled = false;
    // Spread over more than one shard.
    const tags = Array.from({ length: 20 }, (_, i) => `tag-${i}`);

    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const getTagData = trackedShard(() => 5);

    startRequest();
    await tagCache.hasBeenRevalidated(tags, 10);
    await Promise.all(pending);
    now += REFRESH_MS + 1;
    getTagData.mockClear();
    getTagData.mockRejectedValueOnce(new Error('shard unavailable')).mockImplementationOnce(
      () =>
        new Promise<TagData>((resolve) => {
          release = () => resolve({});
        }),
    );
    startRequest();
    await tagCache.hasBeenRevalidated(tags, 10);

    const refresh = Promise.all(pending).then(() => {
      settled = true;
    });

    // Lets the refresh start its reads and the first one fail.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(getTagData.mock.calls.length).toBeGreaterThan(1);
    expect(settled).toBe(false);

    release();
    await refresh;

    expect(settled).toBe(true);
  });

  it('counts the refresh time from when the read started', async () => {
    const { tagCache } = await overrides();
    const startedAt = Date.now();
    let now = startedAt;

    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.spyOn(tagShards, 'get').mockReturnValue({
      getTagData: (tags: string[]) => {
        now += 2_000;

        return Promise.resolve(
          Object.fromEntries(
            tags.map((tag) => [tag, { revalidatedAt: 5, stale: null, expire: null }]),
          ),
        );
      },
      writeTags: () => Promise.resolve(),
    });
    startRequest();
    await tagCache.hasBeenRevalidated(['slow'], 10);
    await Promise.all(pending);

    expect(refreshTimes(REFRESHED)).toEqual([startedAt + REFRESH_MS]);
  });

  it('counts a retried read’s refresh time from the first attempt', async () => {
    const { tagCache } = await overrides();
    const getTagData = vi
      .fn<(tags: string[]) => Promise<TagData>>()
      .mockRejectedValueOnce(new Error('shard unavailable'))
      .mockResolvedValue({ x: { revalidatedAt: 5, stale: null, expire: null } });
    const startedAt = Date.now();
    let now = startedAt;

    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.spyOn(tagShards, 'get').mockReturnValue({
      getTagData,
      writeTags: () => Promise.resolve(),
    });
    startRequest();

    // OpenNext swallows the failed read and reads the tag again on the next check.
    await tagCache.hasBeenRevalidated(['x'], 10);
    now += 3_000;
    await tagCache.hasBeenRevalidated(['x'], 10);
    await Promise.all(pending);

    expect(getTagData).toHaveBeenCalledTimes(2);
    expect(refreshTimes(REFRESHED)).toEqual([startedAt + REFRESH_MS]);
  });
});
