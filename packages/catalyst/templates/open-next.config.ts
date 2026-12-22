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

// Records when each Durable Object read starts, so `freshReadStart` can tell how
// fresh the data in a regional entry is. OpenNext reads a tag once per request
// and reads it again only after a failed read. The first start is kept: a later
// one could make an earlier read's data look fresher than it is.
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

// Passed per request by catalyst-gateway on Storefront Hosting: a stub that
// purges this project's tags, and the prefix they carry. Absent elsewhere.
interface GatewayCachePurge {
  stub: { purgeTags(tags: string[]): Promise<void> };
  prefix: string;
}

function getGatewayCachePurge(): GatewayCachePurge | undefined {
  let props: unknown;

  try {
    props = Reflect.get(getCloudflareContext().ctx, 'props');
  } catch {
    // No request context, e.g. at build time.
    return undefined;
  }

  if (typeof props !== 'object' || props === null) return undefined;

  const stub: unknown = Reflect.get(props, 'CATALYST_CACHE_PURGE');
  const prefix: unknown = Reflect.get(props, 'CATALYST_CACHE_TAG_PREFIX');

  if (!stub || typeof prefix !== 'string' || prefix === '') return undefined;

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return { stub: stub as GatewayCachePurge['stub'], prefix };
}

// Regional tag entries the gateway can purge stay for up to a day. A hit on an
// entry older than 10 minutes is still served, and refreshes the entry from its
// Durable Object in the background. So a request only waits on a Durable Object
// when no request read the entry for a day, and a missed purge still shows up
// within 10 minutes and one request.
const PURGEABLE_TAG_MAX_AGE_SEC = 24 * 60 * 60;
const PURGEABLE_TAG_REFRESH_MS = 10 * 60 * 1000;
const REFRESH_AT_HEADER = 'x-catalyst-refresh-at';

// Without the stub nothing evicts an entry early, so it refreshes as often as
// `tag-cache.json` says, the same staleness as an entry that expires. A hit on
// an older entry is still served while it refreshes, for up to an hour; after
// that the next hit waits on the Durable Object again.
const TAG_REFRESH_MS = tagCacheOptions.regionalCacheTtlSeconds * 1000;
const TAG_MAX_AGE_SEC = 60 * 60;

// This request's in-flight tag writes. A purge waits for them, or another data
// center could cache the old state until the entry's next refresh.
const getTagWrites = () =>
  getRequestCache()?.getOrCreate<string, Promise<unknown>>('catalyst:tag-writes');

function trackTagWrites(tags: unknown[], write: Promise<unknown>) {
  const writes = getTagWrites();

  if (!writes) return;

  const settled = write.catch(() => undefined);

  tags.forEach((input) => {
    const tag: unknown = typeof input === 'string' ? input : Reflect.get(Object(input), 'tag');

    if (typeof tag === 'string') writes.set(tag, settled);
  });
}

// The gateway's limit per call.
const MAX_TAGS_PER_PURGE = 100;

function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

async function purgeTags(tags: string[]) {
  const purge = getGatewayCachePurge();

  // Without the stub, entries refresh on the short interval instead.
  if (!purge) return;

  const writes = getTagWrites();

  await Promise.all(tags.map((tag) => writes?.get(tag)));

  // A failed purge throws; OpenNext logs it as "Failed to revalidate tag".
  await Promise.all(chunk(tags, MAX_TAGS_PER_PURGE).map((batch) => purge.stub.purgeTags(batch)));
}

const gatewayCachePurge = {
  name: 'catalyst-gateway',
  invalidateTags: purgeTags,
  // Only used for Pages Router `res.revalidate()`.
  invalidatePaths: (paths: Array<{ rawPath: string }>) =>
    purgeTags(paths.map((path) => `_N_T_${path.rawPath}`)),
};

// Only data read in the last 2s gets the long TTL. The gateway purges at least
// 5s after a write, so an older read could cache stale data past the purge.
const FRESH_READ_MS = 2_000;

function requestUrl(request: RequestInfo | URL): string {
  if (typeof request === 'string') return request;

  return request instanceof URL ? request.href : request.url;
}

// Tags the gateway can purge. A comma would split the tag in `cache-tag`.
const PURGEABLE_TAG = /^[\x21-\x2b\x2d-\x7e]+$/;
const MAX_CACHE_TAG_LENGTH = 1024;

// Keys look like `http://local.cache/shard/<shardId>?tag=<tag>`.
function parseTagKey(request: RequestInfo | URL) {
  const match = /\/shard\/([^?]*)\?tag=(.*)$/.exec(requestUrl(request));

  if (!match) return undefined;

  const [, shardId = '', encodedTag = ''] = match;

  return { shardId, tag: decodeURIComponent(encodedTag) };
}

// When this request started reading the entry's data from its Durable Object,
// if that was recent enough for the entry to be kept long.
function freshReadStart(request: RequestInfo | URL, prefix: string): number | undefined {
  const key = parseTagKey(request);

  if (!key) return undefined;

  const { shardId, tag } = key;

  if (!PURGEABLE_TAG.test(tag) || prefix.length + tag.length > MAX_CACHE_TAG_LENGTH) {
    return undefined;
  }

  const startedAt = getReadStarts()?.get(`${shardId}|${tag}`);

  return startedAt !== undefined && Date.now() - startedAt < FRESH_READ_MS ? startedAt : undefined;
}

function withPurgeableTags(
  request: RequestInfo | URL,
  response: Response,
  prefix: string,
  canRefresh: boolean,
): Response {
  const tags = response.headers.get('cache-tag');

  // An entry without tags can't be purged, so it keeps the short TTL.
  if (!tags) return response;

  const headers = new Headers(response.headers);

  headers.set(
    'cache-tag',
    tags
      .split(',')
      .map((tag) => `${prefix}${tag}`)
      .join(','),
  );

  const readStart = freshReadStart(request, prefix);

  // Without the background refresh, the refresh interval is the TTL.
  if (readStart !== undefined && canRefresh) {
    headers.set('cache-control', `max-age=${PURGEABLE_TAG_MAX_AGE_SEC}`);
    headers.set(REFRESH_AT_HEADER, String(readStart + PURGEABLE_TAG_REFRESH_MS));
  } else if (readStart !== undefined) {
    headers.set('cache-control', `max-age=${PURGEABLE_TAG_REFRESH_MS / 1000}`);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Without the stub: the entry refreshes `TAG_REFRESH_MS` after its read started
// and stays for an hour. Without a read start, it keeps OpenNext's TTL.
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

// The tag cache methods the background refresh uses. Public at runtime.
interface TagCacheRefresh {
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

// A shard reads a group's tags in one SQL query, which takes at most 100
// parameters. Over that, the read returns `{}`, and with
// `regionalCacheDangerouslyPersistMissingTags` every tag would be stored as
// never revalidated.
const MAX_TAGS_PER_READ = 100;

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

    await Promise.all(
      groups.map(async (group) => {
        const stub = refresh.getDurableObjectStub(group.doId);

        await refresh.putToRegionalCache(group, stub, await stub.getTagData(group.tags));
      }),
    );
  } catch {
    // The entry stays; the next hit after its refresh time tries again.
  } finally {
    entries.forEach(([, url]) => refreshing.delete(url));
  }
}

function scheduleRefresh(refresh: TagCacheRefresh, request: RequestInfo | URL) {
  const key = parseTagKey(request);
  const url = requestUrl(request);
  const batch = getRequestCache()?.getOrCreate<string, string>('catalyst:tag-refresh');

  const startedAt = refreshing.get(url);

  if (!key || !batch || (startedAt !== undefined && Date.now() - startedAt < REFRESH_LEASE_MS)) {
    return;
  }

  refreshing.set(url, Date.now());
  batch.set(key.tag, url);

  if (batch.size === 1) {
    // Reflect, like `props` above: the template has no Workers types.
    const context = getCloudflareContext();
    const waitUntil: unknown = Reflect.get(context.ctx, 'waitUntil');

    if (typeof waitUntil === 'function') {
      Reflect.apply(waitUntil, context.ctx, [refreshTags(refresh, batch)]);
    }
  }
}

// The tag cache's regional entries refresh in the background. With the stub,
// they go to a separate cache with prefixed tags, refresh every 10 minutes and
// stay up to a day; without it, to another separate cache, refresh on the short
// interval and stay up to an hour. Relies on `getCacheInstance` and
// `writeTags`; if they change, nothing is wrapped. Without the methods the
// refresh uses, entries expire instead: after 10 minutes with the stub, on
// OpenNext's short TTL without it.
function withPurgeableRegionalTags<T>(tagCache: T): T {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  const internals = tagCache as unknown as Partial<TagCacheRefresh> & {
    getCacheInstance(): Promise<Cache | undefined>;
    writeTags(tags: unknown[]): Promise<void>;
  };

  if (
    typeof internals.getCacheInstance !== 'function' ||
    typeof internals.writeTags !== 'function'
  ) {
    return tagCache;
  }

  const refresh =
    typeof internals.groupTagsByDO === 'function' &&
    typeof internals.getDurableObjectStub === 'function' &&
    typeof internals.putToRegionalCache === 'function'
      ? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        (internals as TagCacheRefresh)
      : undefined;
  const getCacheInstance = internals.getCacheInstance.bind(internals);
  const writeTags = internals.writeTags.bind(internals);

  internals.writeTags = (tags) => {
    const write = writeTags(tags);

    trackTagWrites(tags, write);

    return write;
  };

  let purgeableCache: Promise<Cache> | undefined;
  let refreshedCache: Promise<Cache> | undefined;

  internals.getCacheInstance = async () => {
    const purge = getGatewayCachePurge();

    purgeableCache ??= caches.open('sharded-do-tag-cache-purgeable');
    // Entries kept for an hour stay out of OpenNext's own cache: a build without
    // the refresh, e.g. after a rollback, would read them for the whole hour.
    refreshedCache ??= caches.open('sharded-do-tag-cache-refreshed');

    const [ownCache, purgeable, refreshed] = await Promise.all([
      getCacheInstance(),
      purgeableCache,
      refreshedCache,
    ]);

    if (!ownCache) return undefined;

    // A tag write clears every cache.
    const deleteFromAll = async (request: RequestInfo | URL) =>
      (
        await Promise.all([ownCache, purgeable, refreshed].map((target) => target.delete(request)))
      ).some(Boolean);

    // A hit past its refresh time is served and refreshed in the background.
    const matchAndRefresh = (target: Cache) => async (request: RequestInfo | URL) => {
      const response = await target.match(request);

      if (response && refresh && isDueForRefresh(response)) {
        scheduleRefresh(refresh, request);
      }

      return response;
    };

    let regionalCache: Pick<Cache, 'match' | 'delete' | 'put'>;

    if (purge) {
      regionalCache = {
        match: matchAndRefresh(purgeable),
        delete: deleteFromAll,
        put: (request, response) =>
          purgeable.put(
            request,
            withPurgeableTags(request, response, purge.prefix, refresh !== undefined),
          ),
      };
    } else if (refresh) {
      regionalCache = {
        match: matchAndRefresh(refreshed),
        delete: deleteFromAll,
        put: (request, response) => refreshed.put(request, withRefreshTime(request, response)),
      };
    } else {
      // Without the refresh, entries keep OpenNext's TTL in its own cache.
      regionalCache = {
        match: ownCache.match.bind(ownCache),
        delete: deleteFromAll,
        put: ownCache.put.bind(ownCache),
      };
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    return regionalCache as Cache;
  };

  return tagCache;
}

const cloudflareConfig = defineCloudflareConfig({
  // Purges the tag cache's regional entries; see `withPurgeableRegionalTags`.
  cachePurge: gatewayCachePurge,
  incrementalCache: withRegionalCache(r2IncrementalCache, {
    mode: 'long-lived',
    // Hits must still check tags: nothing purges this cache. Next 15 turns the
    // check off once `cachePurge` is set, so set both options explicitly.
    bypassTagCacheOnCacheHit: false,
    shouldLazilyUpdateOnCacheHit: true,
  }),
  queue: queueCache(selfFetchQueue, {
    regionalCacheTtlSec: 5,
    waitForQueueAck: true,
  }),
  routePreloadingBehavior: 'withWaitUntil',
  tagCache: withPurgeableRegionalTags(
    trackTagReadStarts(
      doShardedTagCache({
        // Few shards on purpose: an idle Durable Object takes 0.5-1s to answer,
        // and spreading a store's tag reads over more objects leaves each one
        // idle more often.
        baseShardSize: 4,
        regionalCache: true,
        // How often regional tag entries refresh without the purge stub, e.g.
        // with direct dispatch or in local preview; with it, see
        // `withPurgeableRegionalTags`. `revalidateTag` clears an entry only in
        // the calling data center, so other data centers can see a revalidated
        // tag this many seconds late, plus one request. If the background
        // refresh can't run, this is the entries' TTL instead.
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
