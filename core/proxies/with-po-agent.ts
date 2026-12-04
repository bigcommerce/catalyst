import { NextResponse } from 'next/server';

import { auth } from '~/auth';
import { getChannelIdFromLocale } from '~/channels.config';
import { buildChannelOrigin } from '~/lib/bigcommerce-origin';
import { getPoAutomationStatus } from '~/lib/po-automation/status';

import { type ProxyFactory } from './compose-proxies';

const CAT_HEADER = 'x-bc-customer-access-token';
const AGENT_PATH = /^\/po-agent(\/.*)?$/;
const GRAPHQL_PATH = /^\/graphql\/?$/;
const CHECKOUT_REQUESTER = 'x-catalyst-graphql-proxy-requester';
const HOP_BY_HOP_RESPONSE_HEADERS = [
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];
// A chat run is bounded by the service's own run timeout; this is only a backstop.
const STREAM_TIMEOUT_MS = 5 * 60 * 1000;

// Headers that never go upstream: the browser's cookies and origin (the platform refuses a private
// token on a request that has them) and anything that could smuggle a buyer identity.
const DROPPED = new Set([
  'cookie',
  'origin',
  'referer',
  'host',
  'connection',
  'content-length',
  CAT_HEADER,
]);

const baseHeaders = (request: Request): Headers => {
  const headers = new Headers();

  request.headers.forEach((value, key) => {
    const name = key.toLowerCase();

    if (!DROPPED.has(name) && !name.startsWith('sec-') && !name.startsWith('x-forwarded-')) {
      headers.set(key, value);
    }
  });
  headers.set('accept-encoding', 'identity');

  return headers;
};

const forward = async (request: Request, url: URL, headers: Headers): Promise<Response> => {
  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const upstream = await fetch(url, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: 'manual',
    cache: 'no-store',
    // Not request.signal: it can fire when the proxy returns, which would cut a stream still being piped.
    // A browser that disconnects cancels the returned body, which cancels this fetch.
    signal: AbortSignal.timeout(STREAM_TIMEOUT_MS),
  });
  const responseHeaders = new Headers(upstream.headers);

  // Hop-by-hop and framing headers describe the upstream connection, not this one: copying them makes
  // Next frame a stream that is already framed, and the browser drops it (ERR_INCOMPLETE_CHUNKED_ENCODING).
  HOP_BY_HOP_RESPONSE_HEADERS.forEach((name) => responseHeaders.delete(name));

  // A chat stream must reach the browser as it is written.
  if (responseHeaders.get('content-type')?.includes('text/event-stream')) {
    responseHeaders.set('cache-control', 'no-cache, no-transform');
    responseHeaders.set('x-accel-buffering', 'no');
  }

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
};

const upstreamUrl = (pathname: string, search: string): URL | null => {
  const storeHash = process.env.BIGCOMMERCE_STORE_HASH;
  const channelId = getChannelIdFromLocale();

  if (!storeHash || !channelId) {
    return null;
  }

  const url = new URL(
    pathname.replace(/\/+$/, '') || '/',
    buildChannelOrigin(storeHash, channelId),
  );

  url.search = search;

  return url;
};

// The PO agent and the widget's catalog queries live on the store's canonical host, which a Catalyst
// page cannot reach from the browser. The server adds the buyer's customer access token (CAT), which
// the browser never holds.
export const withPoAgent: ProxyFactory = (next) => {
  return async (request, event) => {
    const { pathname, search } = request.nextUrl;
    const isAgent = AGENT_PATH.test(pathname);
    const isGraphql = GRAPHQL_PATH.test(pathname) && !request.headers.has(CHECKOUT_REQUESTER);

    if (!(isAgent || isGraphql)) {
      return next(request, event);
    }

    // Follows the channel setting in the merchant's control panel (cached, fails closed). A store
    // without PO Automation sees no change at all.
    if (!(await getPoAutomationStatus())) {
      return next(request, event);
    }

    // The CAT is only ever attached for a same-origin browser request, never for a cross-site post.
    const site = request.headers.get('sec-fetch-site');

    if (request.method !== 'GET' && site && site !== 'same-origin') {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }

    const url = upstreamUrl(pathname, search);

    if (!url) {
      return NextResponse.json({ error: 'Bad Gateway' }, { status: 502 });
    }

    return auth(async (req) => {
      const headers = baseHeaders(req);
      const cat = req.auth?.user?.customerAccessToken;

      if (cat) {
        headers.set(CAT_HEADER, cat);

        if (isGraphql) {
          // The platform refuses a CAT together with a browser's public token, so a signed-in buyer's
          // GraphQL call is made server to server with the private token, which stays on the server.
          headers.set('authorization', `Bearer ${process.env.BIGCOMMERCE_STOREFRONT_TOKEN ?? ''}`);
          headers.delete('user-agent');
        }
      }

      try {
        const response = await forward(req, url, headers);

        return response;
      } catch {
        return NextResponse.json({ error: 'Bad Gateway' }, { status: 502 });
      }
      // @ts-expect-error auth() overload expects middleware return type, but we return a Response directly for the proxy
    })(request, event);
  };
};
