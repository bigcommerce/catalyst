import { composeProxies } from './proxies/compose-proxies';
import { withAnalyticsCookies } from './proxies/with-analytics-cookies';
import { withAuth } from './proxies/with-auth';
import { withChannelId } from './proxies/with-channel-id';
import { withGraphqlProxy } from './proxies/with-graphql-proxy';
import { withIntl } from './proxies/with-intl';
import { withKvPrefetch } from './proxies/with-kv-prefetch';
import { withRoutes } from './proxies/with-routes';
import { withUcpProxy } from './proxies/with-ucp-proxy';

export const proxy = composeProxies(
  withUcpProxy,
  withAuth,
  withKvPrefetch,
  withAnalyticsCookies,
  withIntl,
  withChannelId,
  withGraphqlProxy,
  withRoutes,
);

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - _vercel (vercel internals, eg: web vitals)
     * - favicon.ico (favicon file)
     * - admin (admin panel)
     * - sitemap.xml (sitemap route)
     * - xmlsitemap.php (legacy sitemap route)
     * - robots.txt (robots route)
     */
    '/((?!api|admin|_next/static|_next/image|_vercel|favicon.ico|xmlsitemap.php|sitemap.xml|robots.txt).*)',
    /*
     * UCP endpoints, proxied to the store's canonical domain by `withUcpProxy`. Declared
     * separately so the `api` exclusion above keeps applying to every other API route.
     */
    '/api/ucp/:path*',
  ],
};
