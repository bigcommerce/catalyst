import { defineCloudflareConfig, type OpenNextConfig } from '@opennextjs/cloudflare';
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
  // nor tag-checked, and `revalidateTag` silently stops working.
  incrementalCache: withRegionalCache(r2IncrementalCache, {
    mode: 'long-lived',
  }),
  queue: queueCache(selfFetchQueue, {
    regionalCacheTtlSec: 5,
    waitForQueueAck: true,
  }),
  routePreloadingBehavior: 'withWaitUntil',
  tagCache: doShardedTagCache({
    // Few shards on purpose: an idle Durable Object takes 0.5-1s to answer,
    // and spreading a store's tag reads over more objects leaves each one
    // idle more often.
    baseShardSize: 4,
    regionalCache: true,
    // Every cache hit checks its tags, so once this expires the next hit goes
    // to the Durable Object shards. `revalidateTag` clears this entry only in
    // the calling data center, so other data centers can see a revalidated tag
    // up to this many seconds late.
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
    // Send the cookies and headers of the route handler or Server Action after
    // the proxy's, as Next does. OpenNext defaults to the reverse, and the
    // browser keeps the last `Set-Cookie` for a name. The auth proxy re-issues
    // the session cookie on every signed-in request, so by default its copy
    // overrode the logout route's deletion: the shopper stayed signed in with a
    // revoked token and was redirected between `/login` and `/logout` forever.
    headersAndCookiesPriority: () => 'handler',
  },
};

export default config;
