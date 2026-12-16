import { type NextRequest } from 'next/server';

/**
 * Whether a request that changes something comes from another site: the buyer's identity is only
 * ever used for the storefront's own pages.
 *
 * @param {NextRequest} request - The incoming request.
 * @returns {boolean} True for a non-GET request whose `Sec-Fetch-Site` or `Origin` names another site.
 */
export function isCrossSiteRequest(request: NextRequest): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');

  return (
    request.method !== 'GET' &&
    Boolean(
      (fetchSite && fetchSite !== 'same-origin') || (origin && origin !== request.nextUrl.origin),
    )
  );
}
