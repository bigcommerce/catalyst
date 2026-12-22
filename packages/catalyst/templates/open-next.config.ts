import {
  defineCloudflareConfig,
  getCloudflareContext,
  type OpenNextConfig,
} from '@opennextjs/cloudflare';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';
import { withRegionalCache } from '@opennextjs/cloudflare/overrides/incremental-cache/regional-cache';
import queueCache from '@opennextjs/cloudflare/overrides/queue/queue-cache';
import doShardedTagCache from '@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache';

// `catalyst build` writes the project's tag cache options here, validated and
// with defaults filled in, from `catalyst.config.json`.
import tagCacheOptions from './tag-cache.json';

// OpenNext's `doQueue` cannot be used on native hosting: its Durable Object
// requires a `WORKER_SELF_REFERENCE` service binding, which a dispatch-namespace
// script cannot have. See LTRAC-1457 for why the alternatives were rejected.
//
// No binding is required. The revalidation is a HEAD request to the page's own
// public URL carrying the build-time preview secret, which is exactly what the
// Durable Object issues once it holds the service handle. Sending it with a
// plain `fetch` leaves and re-enters through the dispatch router and arrives at
// the same Worker. `global_fetch_strictly_public` is set, so the subrequest is
// not short-circuited internally.
//
// Wrapped in `queueCache` below so concurrent stale hits for one path collapse
// into a single revalidation. What is lost relative to the Durable Object is its
// retry and max-concurrency handling; a failed revalidation is retried on the
// next stale hit rather than by the queue itself.

// Matches the Durable Object's default. Without a bound, a hanging revalidation
// would sit in `waitUntil` holding the invocation alive.
const REVALIDATION_TIMEOUT_MS = 10_000;

const selfFetchQueue = {
  name: 'self-fetch-queue',
  async send({ MessageBody: { host, url } }: { MessageBody: { host: string; url: string } }) {
    const protocol = host.includes('localhost') ? 'http' : 'https';

    const response = await fetch(`${protocol}://${host}${url}`, {
      method: 'HEAD',
      headers: {
        // Inlined at build time; authorizes the revalidation. The name is
        // Next's, so the leading underscores are not ours to rename.
        // eslint-disable-next-line no-underscore-dangle
        'x-prerender-revalidate': process.env.__NEXT_PREVIEW_MODE_ID ?? '',
        'x-isr': '1',
      },
      signal: AbortSignal.timeout(REVALIDATION_TIMEOUT_MS),
    });

    // `fetch` resolves for 4xx/5xx, so a failed regeneration would otherwise be
    // indistinguishable from success. Throwing surfaces it: `queueCache` logs
    // the error and, with `waitForQueueAck`, skips caching the attempt — so the
    // next stale hit retries rather than the failure being swallowed. Silent
    // failure is the exact bug this queue exists to fix.
    if (!response.ok) {
      throw new Error(`Revalidation of ${url} failed with status ${response.status}`);
    }
  },
};

// Every cache hit checks its tags, and an idle Durable Object takes 0.5-1s to
// answer. OpenNext lets a regional tag entry expire after `regionalCacheTtlSec`,
// so the next hit waits on the Durable Object. Here an entry stays for an hour
// instead, and a hit on one older than `regionalCacheTtlSec` is served while it
// reads its tags again in the background. Staleness stays the same, except that
// the first hit after a quiet spell can get a version up to an hour old, once.
// After an hour without a hit, the next one waits on the Durable Object again.
const TAG_REFRESH_MS = tagCacheOptions.regionalCacheTtlSeconds * 1000;
const TAG_MAX_AGE_SEC = 60 * 60;
const REFRESH_AT_HEADER = 'x-catalyst-refresh-at';

interface OpenNextRequestStore {
  requestCache: { getOrCreate<K, V>(key: string): Map<K, V> };
}

// The same per-request store OpenNext's tag cache uses for its own memo.
const getRequestCache = () => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  const als = Reflect.get(globalThis, '__openNextAls') as
    | { getStore(): OpenNextRequestStore | undefined }
    | undefined;

  return als?.getStore()?.requestCache;
};

// When each tag's shard read started in this request, keyed `<shardId>|<tag>`.
const getReadStarts = () =>
  getRequestCache()?.getOrCreate<string, number>('catalyst:tag-read-starts');

interface TagCacheStub {
  getTagData(tags: string[]): Promise<Record<string, unknown>>;
  writeTags(tags: Array<{ tag: string }>): Promise<void>;
}

// Records when each Durable Object read starts, so an entry's refresh time
// counts from when its data was read. OpenNext reads a tag once per request and
// reads it again only after a failed read. The first start is kept: a later one
// could make an earlier read's data look fresher than it is.
function trackTagReadStarts<T>(tagCache: T): T {
  // `getDurableObjectStub` is private in OpenNext's types but public at runtime.
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  const factory = tagCache as unknown as {
    getDurableObjectStub?: (doId: { shardId: string }) => TagCacheStub;
  };

  if (typeof factory.getDurableObjectStub !== 'function') return tagCache;

  const getStub = factory.getDurableObjectStub.bind(factory);

  factory.getDurableObjectStub = (doId) => {
    const stub = getStub(doId);

    return {
      getTagData: (tags) => {
        const startedAt = Date.now();
        const starts = getReadStarts();

        tags.forEach((tag) => {
          const key = `${doId.shardId}|${tag}`;

          if (!starts?.has(key)) starts?.set(key, startedAt);
        });

        return stub.getTagData(tags);
      },
      writeTags: (tags) => stub.writeTags(tags),
    };
  };

  return tagCache;
}

function requestUrl(request: RequestInfo | URL): string {
  if (typeof request === 'string') return request;

  return request instanceof URL ? request.href : request.url;
}

// Keys look like `http://local.cache/shard/<shardId>?tag=<tag>`.
function parseTagKey(request: RequestInfo | URL) {
  const match = /\/shard\/([^?]*)\?tag=(.*)$/.exec(requestUrl(request));

  if (!match) return undefined;

  const [, shardId = '', encodedTag = ''] = match;

  return { shardId, tag: decodeURIComponent(encodedTag) };
}

// The entry refreshes `TAG_REFRESH_MS` after its read started and stays for an
// hour. Without a read start, it keeps OpenNext's TTL.
function withRefreshTime(request: RequestInfo | URL, response: Response): Response {
  const key = parseTagKey(request);
  const readStart = key ? getReadStarts()?.get(`${key.shardId}|${key.tag}`) : undefined;

  if (readStart === undefined) return response;

  const headers = new Headers(response.headers);

  headers.set('cache-control', `max-age=${TAG_MAX_AGE_SEC}`);
  headers.set(REFRESH_AT_HEADER, String(readStart + TAG_REFRESH_MS));

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isDueForRefresh(response: Response): boolean {
  const refreshAt = Number(response.headers.get(REFRESH_AT_HEADER));

  return refreshAt > 0 && Date.now() >= refreshAt;
}

interface ShardGroup {
  doId: { shardId: string };
  tags: string[];
}

// The tag cache methods the refresh uses. Public at runtime.
interface TagCacheRefresh {
  getCacheInstance(): Promise<Cache | undefined>;
  groupTagsByDO(opts: { tags: string[] }): ShardGroup[];
  getDurableObjectStub(doId: ShardGroup['doId']): TagCacheStub;
  putToRegionalCache(
    key: ShardGroup,
    stub: TagCacheStub,
    tagData: Record<string, unknown>,
  ): Promise<void>;
}

// When this isolate started refreshing each entry, so concurrent requests
// refresh it once. A refresh that `waitUntil` cut off never clears its entry,
// so it lapses after the 30 seconds `waitUntil` allows.
const refreshing = new Map<string, number>();
const REFRESH_LEASE_MS = 30_000;
// Cut-off refreshes never clear their entries, so lapsed ones are pruned once
// the map holds this many.
const MAX_REFRESHING = 1_000;

// Claims the entry's refresh for this isolate, unless a refresh is under way.
function leaseRefresh(url: string): boolean {
  const now = Date.now();
  const startedAt = refreshing.get(url);

  if (startedAt !== undefined && now - startedAt < REFRESH_LEASE_MS) return false;

  if (refreshing.size >= MAX_REFRESHING) {
    refreshing.forEach((leasedAt, leasedUrl) => {
      if (now - leasedAt >= REFRESH_LEASE_MS) refreshing.delete(leasedUrl);
    });
  }

  refreshing.set(url, now);

  return true;
}

// A shard reads a group's tags in one SQL query, which takes at most 100
// parameters. Over that, the read returns `{}`, and with
// `regionalCacheDangerouslyPersistMissingTags` every tag would be stored as
// never revalidated.
const MAX_TAGS_PER_READ = 100;

function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

// Reads the tags again from their Durable Objects and stores the result, which
// gets a new refresh time. A failed refresh leaves the entry for a later hit.
async function refreshTags(refresh: TagCacheRefresh, batch: Map<string, string>) {
  // Lets the other entries this read hits join the batch.
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

  const entries = [...batch];

  batch.clear();

  try {
    const groups = refresh
      .groupTagsByDO({ tags: entries.map(([tag]) => tag) })
      .flatMap(({ doId, tags }) =>
        chunk(tags, MAX_TAGS_PER_READ).map((part) => ({ doId, tags: part })),
      );

    // Settled, not all: one failed shard must not end `waitUntil`, and release
    // the entries, while the other shards are still reading.
    await Promise.allSettled(
      groups.map(async (group) => {
        const stub = refresh.getDurableObjectStub(group.doId);

        await refresh.putToRegionalCache(group, stub, await stub.getTagData(group.tags));
      }),
    );
  } catch {
    // A failed entry stays; the next hit after its refresh time tries again.
  } finally {
    entries.forEach(([, url]) => refreshing.delete(url));
  }
}

function scheduleRefresh(refresh: TagCacheRefresh, request: RequestInfo | URL) {
  const key = parseTagKey(request);
  const url = requestUrl(request);
  const batch = getRequestCache()?.getOrCreate<string, string>('catalyst:tag-refresh');

  if (!key || !batch || !leaseRefresh(url)) return;

  batch.set(key.tag, url);

  if (batch.size === 1) {
    // Reflect: the template has no Workers types.
    const context = getCloudflareContext();
    const waitUntil: unknown = Reflect.get(context.ctx, 'waitUntil');

    if (typeof waitUntil === 'function') {
      Reflect.apply(waitUntil, context.ctx, [refreshTags(refresh, batch)]);
    }
  }
}

// Keeps the tag cache's regional entries for an hour and refreshes them in the
// background. Relies on the methods in `TagCacheRefresh`; if any is missing,
// nothing is wrapped and entries expire as OpenNext intends.
function withRefreshedRegionalTags<T>(tagCache: T): T {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  const internals = tagCache as unknown as Partial<TagCacheRefresh>;

  if (
    typeof internals.getCacheInstance !== 'function' ||
    typeof internals.groupTagsByDO !== 'function' ||
    typeof internals.getDurableObjectStub !== 'function' ||
    typeof internals.putToRegionalCache !== 'function'
  ) {
    return tagCache;
  }

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  const refresh = internals as TagCacheRefresh;
  const getCacheInstance = internals.getCacheInstance.bind(internals);
  let refreshedCache: Promise<Cache> | undefined;

  internals.getCacheInstance = async () => {
    // Entries kept for an hour stay out of OpenNext's own cache: a build without
    // the refresh, e.g. after a rollback, would read them for the whole hour.
    refreshedCache ??= caches.open('sharded-do-tag-cache-refreshed');

    const [ownCache, cache] = await Promise.all([getCacheInstance(), refreshedCache]);

    if (!ownCache) return undefined;

    const regionalCache: Pick<Cache, 'match' | 'delete' | 'put'> = {
      // A hit past its refresh time is served and refreshed in the background.
      match: async (request) => {
        const response = await cache.match(request);

        if (response && isDueForRefresh(response)) scheduleRefresh(refresh, request);

        return response;
      },
      // A tag write clears both caches.
      delete: async (request) =>
        (await Promise.all([ownCache.delete(request), cache.delete(request)])).some(Boolean),
      put: (request, response) => cache.put(request, withRefreshTime(request, response)),
    };

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    return regionalCache as Cache;
  };

  return tagCache;
}

const cloudflareConfig = defineCloudflareConfig({
  // The absence of `cachePurge` and `bypassTagCacheOnCacheHit` is deliberate.
  // Invalidating regional (Cache API) entries needs either a CDN purge that
  // evicts them or a tag-cache check on every hit; this takes the second.
  //
  // Do not restore `cachePurge` without reading LTRAC-1458 first. OpenNext's
  // `isPurgeCacheEnabled()` checks only whether it is *declared*, never whether
  // it can authenticate, and declaring it turns off both
  // `shouldLazilyUpdateOnCacheHit` and the tag check. A purge that cannot
  // authenticate therefore leaves entries neither purged, nor refreshed from R2,
  // nor tag-checked, and `revalidateTag` silently stops working. LTRAC-3047 also
  // dropped a purge through catalyst-gateway: purge-by-tag limits are shared by
  // the whole Cloudflare account, and every cart change calls `revalidateTag`.
  incrementalCache: withRegionalCache(r2IncrementalCache, {
    mode: 'long-lived',
  }),
  queue: queueCache(selfFetchQueue, {
    regionalCacheTtlSec: 5,
    waitForQueueAck: true,
  }),
  routePreloadingBehavior: 'withWaitUntil',
  tagCache: withRefreshedRegionalTags(
    trackTagReadStarts(
      doShardedTagCache({
        // Few shards on purpose: an idle Durable Object takes 0.5-1s to answer,
        // and spreading a store's tag reads over more objects leaves each one
        // idle more often.
        baseShardSize: 4,
        regionalCache: true,
        // How often a regional tag entry refreshes; see
        // `withRefreshedRegionalTags`. `revalidateTag` clears an entry only in
        // the calling data center, so other data centers can see a revalidated
        // tag this many seconds late, plus one request. If the refresh can't
        // run, this is the entries' TTL instead.
        regionalCacheTtlSec: tagCacheOptions.regionalCacheTtlSeconds,
        regionalCacheDangerouslyPersistMissingTags: true,
        shardReplication: {
          numberOfSoftReplicas: 1,
          numberOfHardReplicas: 1,
          regionalReplication: {
            defaultRegion: 'enam',
          },
        },
      }),
    ),
  ),
  enableCacheInterception: false,
});

const config: OpenNextConfig = {
  // Invoke Next through `node` on its published bin rather than the
  // `node_modules/.bin/next` shim. OpenNext runs this string via
  // `execSync`, which shells out to cmd.exe on native Windows — where the
  // extensionless POSIX shim and forward-slash path both fail to resolve.
  // Calling `node <bin>` works identically across sh and cmd.exe (node.exe
  // accepts forward slashes) while still bypassing the project's `build`
  // script so the `generate` step is skipped.
  buildCommand: 'node ./node_modules/next/dist/bin/next build',
  ...cloudflareConfig,
  dangerous: {
    ...cloudflareConfig.dangerous,
    // Match Next: a route handler's cookies and headers win over the proxy's.
    // With OpenNext's default, the session cookie the auth proxy re-issues
    // overrides the logout route's deletion and logout loops.
    headersAndCookiesPriority: () => 'handler',
  },
};

export default config;
