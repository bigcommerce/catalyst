import { BigCommerceAPIError } from '@bigcommerce/catalyst-client';
import { NextFetchEvent, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { auth } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';
import {
  getProductViewsCookie,
  getVisitIdCookie,
  getVisitorIdCookie,
  setProductViewsCookie,
} from '~/lib/analytics/bigcommerce';
import { sendProductViewedEvent } from '~/lib/analytics/bigcommerce/data-events';
import { addProductView } from '~/lib/analytics/bigcommerce/product-views';
import { isAnalyticsDisabled } from '~/lib/analytics/is-analytics-disabled';
import { isInteractiveRequest } from '~/lib/analytics/is-interactive-request';
import { kvKey, STORE_STATUS_KEY } from '~/lib/kv/keys';
import { getRedirectSearch, splitRouteLookupSearch } from '~/lib/routes/route-lookup-search';

import { kv } from '../lib/kv';

import { type ProxyFactory } from './compose-proxies';

const trailingSlashDisabled = process.env.TRAILING_SLASH === 'false';

const GetRouteQuery = graphql(`
  query GetRouteQuery($path: String!) {
    site {
      route(path: $path, redirectBehavior: FOLLOW) {
        redirect {
          to {
            __typename
            ... on BlogPostRedirect {
              path
            }
            ... on BrandRedirect {
              path
            }
            ... on CategoryRedirect {
              path
            }
            ... on PageRedirect {
              path
            }
            ... on ProductRedirect {
              path
            }
            ... on ManualRedirect {
              url
            }
          }
          fromPath
          toUrl
        }
        node {
          __typename
          id
          ... on Product {
            entityId
          }
          ... on Category {
            entityId
          }
          ... on Brand {
            entityId
          }
          ... on BlogPost {
            entityId
          }
        }
      }
    }
  }
`);

const getRoute = async (path: string, channelId?: string, customerAccessToken?: string) => {
  const response = await client.fetch({
    document: GetRouteQuery,
    variables: { path },
    customerAccessToken,
    // Proxy fetches aren't Data-Cached (KV is the cache), and no-store forwards the shopper IP.
    fetchOptions: { cache: 'no-store' },
    channelId,
  });

  return response.data.site.route;
};

const getRawWebPageContentQuery = graphql(`
  query getRawWebPageContent($id: ID!) {
    node(id: $id) {
      __typename
      ... on RawHtmlPage {
        htmlBody
      }
    }
  }
`);

const getRawWebPageContent = async (id: string, customerAccessToken?: string) => {
  const response = await client.fetch({
    document: getRawWebPageContentQuery,
    variables: { id },
    fetchOptions: { cache: 'no-store' },
    customerAccessToken,
  });

  const node = response.data.node;

  if (node?.__typename !== 'RawHtmlPage') {
    throw new Error('Failed to fetch raw web page content');
  }

  return node;
};

const GetStoreStatusQuery = graphql(`
  query getStoreStatus {
    site {
      settings {
        status
      }
    }
  }
`);

const getStoreStatus = async (channelId?: string) => {
  const { data } = await client.fetch({
    document: GetStoreStatusQuery,
    fetchOptions: { cache: 'no-store' },
    channelId,
  });

  return data.site.settings?.status;
};

type Route = Awaited<ReturnType<typeof getRoute>>;
type StorefrontStatusType = ReturnType<typeof graphql.scalar<'StorefrontStatusType'>>;

interface RouteCache {
  route: Route;
  expiryTime: number;
}

interface StorefrontStatusCache {
  status: StorefrontStatusType;
  expiryTime: number;
}

const StorefrontStatusCacheSchema = z.object({
  status: z.union([
    z.literal('HIBERNATION'),
    z.literal('LAUNCHED'),
    z.literal('MAINTENANCE'),
    z.literal('PRE_LAUNCH'),
  ]),
  expiryTime: z.number(),
});

const RedirectSchema = z.object({
  to: z.union([
    z.object({ __typename: z.literal('BlogPostRedirect'), path: z.string() }),
    z.object({ __typename: z.literal('BrandRedirect'), path: z.string() }),
    z.object({ __typename: z.literal('CategoryRedirect'), path: z.string() }),
    z.object({ __typename: z.literal('PageRedirect'), path: z.string() }),
    z.object({ __typename: z.literal('ProductRedirect'), path: z.string() }),
    z.object({ __typename: z.literal('ManualRedirect'), url: z.string() }),
  ]),
  fromPath: z.string(),
  toUrl: z.string(),
});

const NodeSchema = z.union([
  z.object({ __typename: z.literal('Product'), entityId: z.number() }),
  z.object({ __typename: z.literal('Category'), entityId: z.number() }),
  z.object({ __typename: z.literal('Brand'), entityId: z.number() }),
  z.object({ __typename: z.literal('ContactPage'), id: z.string() }),
  z.object({ __typename: z.literal('NormalPage'), id: z.string() }),
  z.object({ __typename: z.literal('RawHtmlPage'), id: z.string() }),
  z.object({ __typename: z.literal('Blog'), id: z.string() }),
  z.object({ __typename: z.literal('BlogPost'), entityId: z.number() }),
]);

const RouteSchema = z.object({
  redirect: z.nullable(RedirectSchema),
  node: z.nullable(NodeSchema),
});

const RouteCacheSchema = z.object({
  route: z.nullable(RouteSchema),
  expiryTime: z.number(),
});

const updateRouteCache = async (
  pathname: string,
  channelId: string,
  event: NextFetchEvent,
): Promise<RouteCache> => {
  const routeCache: RouteCache = {
    route: await getRoute(pathname, channelId),
    expiryTime: Date.now() + 1000 * 60 * 30, // 30 minutes
  };

  event.waitUntil(kv.set(kvKey(pathname, channelId), routeCache));

  return routeCache;
};

const updateStatusCache = async (
  channelId: string,
  event: NextFetchEvent,
): Promise<StorefrontStatusCache> => {
  const status = await getStoreStatus(channelId);

  if (status === undefined) {
    throw new Error('Failed to fetch new storefront status');
  }

  const statusCache: StorefrontStatusCache = {
    status,
    expiryTime: Date.now() + 1000 * 60 * 5, // 5 minutes
  };

  event.waitUntil(kv.set(kvKey(STORE_STATUS_KEY, channelId), statusCache));

  return statusCache;
};

// `prefix` is what `withIntl` matched, via `x-bc-locale-prefix`. Empty means nothing to strip.
const clearLocaleFromPath = (path: string, prefix: string) => {
  if (!prefix) {
    return path;
  }

  if (path === prefix || path === `${prefix}/`) {
    return '/';
  }

  if (path.startsWith(`${prefix}/`)) {
    return path.replace(prefix, '');
  }

  return path;
};

function normalizeForCompare(url: URL): string {
  if (trailingSlashDisabled && url.pathname !== '/' && url.pathname.endsWith('/')) {
    return `${url.pathname.replace(/\/+$/, '')}${url.search}`;
  }

  if (!trailingSlashDisabled && !url.pathname.endsWith('/')) {
    return `${url.pathname}/${url.search}`;
  }

  return `${url.pathname}${url.search}`;
}

const sameInternalUrl = (a: URL, b: URL) =>
  a.origin === b.origin && normalizeForCompare(a) === normalizeForCompare(b);

// Reset and login links carry tokens, which must never become cache keys. `/login` gets legacy
// `?action=change_password` reset links.
const CREDENTIAL_PATH = /^\/(?:change-password|login)\/?$|^\/login\/token\//;

const hasCredentialSuffix = (path: string) =>
  [...path.matchAll(/\//g)].some(({ index }) => CREDENTIAL_PATH.test(path.slice(index)));

// Whether the path is a credential path under some locale prefix, e.g. `/fr/login/token/…`.
// Checked decoded too, as next-intl matches it, and true for a path that can't be decoded.
const mayCarryCredentials = (path: string) => {
  try {
    return hasCredentialSuffix(path) || hasCredentialSuffix(decodeURIComponent(path));
  } catch {
    return true;
  }
};

// Redirects can match on query params, so keep them, minus tracking params.
const routeLookupPath = (url: URL, localePrefix: string) =>
  clearLocaleFromPath(url.pathname + splitRouteLookupSearch(url.search).lookup, localePrefix);

/**
 * The keys `withRoutes` reads for a request on the default channel with no locale prefix: every
 * request on a store with one channel and its locales at "/". `withKvPrefetch` reads them before
 * the channel and prefix are known.
 *
 * @param {NextRequest} request - The incoming request.
 * @returns {string[]} The route and store status keys, or only the status key when the path could
 *   carry credentials, which must never become cache keys.
 */
export const defaultRouteInfoKeys = (request: NextRequest): string[] => {
  const channelId = process.env.BIGCOMMERCE_CHANNEL_ID ?? '';
  const statusKey = kvKey(STORE_STATUS_KEY, channelId);

  if (mayCarryCredentials(request.nextUrl.pathname)) {
    return [statusKey];
  }

  return [kvKey(routeLookupPath(request.nextUrl, ''), channelId), statusKey];
};

// Stale: refresh in the background. Missing: fetch now.
const resolveStatus = async (
  cached: { expiryTime: number } | null | undefined,
  channelId: string,
  event: NextFetchEvent,
) => {
  let statusCache = cached;

  if (statusCache && statusCache.expiryTime < Date.now()) {
    event.waitUntil(updateStatusCache(channelId, event));
  } else if (!statusCache) {
    statusCache = await updateStatusCache(channelId, event);
  }

  const parsedStatus = StorefrontStatusCacheSchema.safeParse(statusCache);

  return parsedStatus.success ? parsedStatus.data.status : undefined;
};

const getRouteInfo = async (
  request: NextRequest,
  event: NextFetchEvent,
  customerAccessToken?: string,
) => {
  const localePrefix = request.headers.get('x-bc-locale-prefix') ?? '';
  const channelId = request.headers.get('x-bc-channel-id') ?? '';

  try {
    const statusKey = kvKey(STORE_STATUS_KEY, channelId);

    if (CREDENTIAL_PATH.test(clearLocaleFromPath(request.nextUrl.pathname, localePrefix))) {
      const cachedStatus = await kv.get<StorefrontStatusCache>(statusKey);

      return { route: null, status: await resolveStatus(cachedStatus, channelId, event) };
    }

    const pathname = routeLookupPath(request.nextUrl, localePrefix);

    const [cachedRoute, statusCache] = await kv.mget<RouteCache | StorefrontStatusCache>(
      kvKey(pathname, channelId),
      statusKey,
    );

    const status = await resolveStatus(statusCache, channelId, event);
    let routeCache = cachedRoute;

    // The KV route cache is shared across customers and isn't namespaced by
    // identity. Authenticated requests bypass it entirely so customer-specific
    // route resolutions can't leak across users in either direction.
    if (customerAccessToken) {
      return {
        route: await getRoute(pathname, channelId, customerAccessToken),
        status,
      };
    }

    if (routeCache && routeCache.expiryTime < Date.now()) {
      event.waitUntil(updateRouteCache(pathname, channelId, event));
    } else if (!routeCache) {
      routeCache = await updateRouteCache(pathname, channelId, event);
    }

    const parsedRoute = RouteCacheSchema.safeParse(routeCache);

    return {
      route: parsedRoute.success ? parsedRoute.data.route : undefined,
      status,
    };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(error);

    return {
      route: undefined,
      status: undefined,
      isRateLimited: error instanceof BigCommerceAPIError && error.status === 429,
    };
  }
};

export const withRoutes: ProxyFactory = () => {
  return (request, event) =>
    // eslint-disable-next-line complexity
    auth(async (req) => {
      const locale = req.headers.get('x-bc-locale') ?? '';
      const localePrefix = req.headers.get('x-bc-locale-prefix') ?? '';
      const customerAccessToken = req.auth?.user?.customerAccessToken;

      const { route, status, isRateLimited } = await getRouteInfo(req, event, customerAccessToken);

      // Without a route, the request would fall through to a 404.
      if (isRateLimited) {
        return NextResponse.rewrite(new URL(`/busy/${locale}`, req.url), { status: 503 });
      }

      if (status === 'MAINTENANCE') {
        // 503 status code not working - https://github.com/vercel/next.js/issues/50155
        return NextResponse.rewrite(new URL(`/${locale}/maintenance`, req.url), { status: 503 });
      }

      const redirectConfig = {
        // Use 301 status code as it is more universally supported by crawlers
        status: 301,
        nextConfig: {
          // Preserve the trailing slash if it was present in the original URL
          // BigCommerce by default returns the trailing slash.
          trailingSlash: process.env.TRAILING_SLASH !== 'false',
        },
      };

      if (route?.redirect) {
        const fromPathSearchParams = new URL(route.redirect.fromPath, req.url).search;
        const searchParams = getRedirectSearch(fromPathSearchParams, req.nextUrl.search);

        switch (route.redirect.to.__typename) {
          case 'BlogPostRedirect':
          case 'BrandRedirect':
          case 'CategoryRedirect':
          case 'PageRedirect':
          case 'ProductRedirect': {
            // For dynamic redirects, assume an internal redirect and construct the URL from the path
            const redirectUrl = new URL(route.redirect.to.path + searchParams, req.url);

            if (sameInternalUrl(req.nextUrl, redirectUrl)) {
              break;
            }

            return NextResponse.redirect(redirectUrl, redirectConfig);
          }

          case 'ManualRedirect': {
            // For manual redirects, to.url will be a relative path if it is an internal redirect and an absolute URL if it is an external redirect.
            // URL constructor will correctly handle both cases.
            // If the manual redirect is an external URL, we should not carry query params.
            const redirectUrl = new URL(route.redirect.to.url, req.url);

            if (redirectUrl.origin === req.nextUrl.origin) {
              redirectUrl.search = searchParams;

              if (sameInternalUrl(req.nextUrl, redirectUrl)) {
                break;
              }
            }

            return NextResponse.redirect(redirectUrl, redirectConfig);
          }

          default: {
            // If for some reason the redirect type is not recognized, use the toUrl as a fallback
            return NextResponse.redirect(route.redirect.toUrl, redirectConfig);
          }
        }
      }

      const node = route?.node;
      let url: string;

      switch (node?.__typename) {
        case 'Brand': {
          url = `/${locale}/brand/${node.entityId}`;
          break;
        }

        case 'Category': {
          url = `/${locale}/category/${node.entityId}`;
          break;
        }

        case 'Product': {
          url = `/${locale}/product/${node.entityId}`;

          const isPrefetch = req.headers.get('Next-Router-Prefetch') === '1';
          const isRSC = req.headers.get('RSC') === '1';

          if (
            !isAnalyticsDisabled() &&
            !isPrefetch &&
            !isRSC &&
            isInteractiveRequest(req) &&
            (await isFirstViewInVisit(node.entityId))
          ) {
            event.waitUntil(recordProductVisit(req, node.entityId));
          }

          break;
        }

        case 'NormalPage': {
          url = `/${locale}/webpages/${node.id}/normal/`;
          break;
        }

        case 'ContactPage': {
          url = `/${locale}/webpages/${node.id}/contact/`;
          break;
        }

        case 'RawHtmlPage': {
          const { htmlBody } = await getRawWebPageContent(node.id, customerAccessToken);

          return new NextResponse(htmlBody, {
            headers: { 'content-type': 'text/html' },
          });
        }

        case 'Blog': {
          url = `/${locale}/blog`;
          break;
        }

        case 'BlogPost': {
          url = `/${locale}/blog/${node.entityId}`;
          break;
        }

        default: {
          const { pathname } = new URL(req.url);

          const cleanPathName = clearLocaleFromPath(pathname, localePrefix);

          url = `/${locale}${cleanPathName}`;
        }
      }

      const rewriteUrl = new URL(url, req.url);

      rewriteUrl.search = req.nextUrl.search;

      return NextResponse.rewrite(rewriteUrl);
      // @ts-expect-error auth() overload expects middleware return type, but we return NextResponse directly for the proxy
    })(request, event);
};

// `ProductViewed` is a mutation BigCommerce can't cache, so refreshes and
// repeat hits on the same PDP would otherwise each send one. Decided before the
// response so the cookie update ships with it.
async function isFirstViewInVisit(productId: number) {
  const visitId = await getVisitIdCookie();

  if (!visitId) {
    return false;
  }

  const productViews = addProductView(await getProductViewsCookie(), visitId, productId);

  if (!productViews) {
    return false;
  }

  await setProductViewsCookie(productViews);

  return true;
}

async function recordProductVisit(request: Request, productId: number) {
  const visitId = await getVisitIdCookie();
  const visitorId = await getVisitorIdCookie();

  if (visitId && visitorId) {
    await sendProductViewedEvent({
      productId,
      initiator: { visitId, visitorId },
      request: {
        url: request.url,
        refererUrl: request.headers.get('referer') || '',
        userAgent: request.headers.get('user-agent') || '',
      },
      channelId: request.headers.get('x-bc-channel-id') || undefined,
    });
  }
}
