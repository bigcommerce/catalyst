import { NextResponse } from 'next/server';
import { z } from 'zod';

import { auth } from '~/auth';
import { getChannelIdFromLocale } from '~/channels.config';
import { client } from '~/client';
import { buildChannelOrigin } from '~/lib/bigcommerce-origin';
import { parseAllowedPoAgentOperation } from '~/lib/po-automation/graphql-operations';
import { isCrossSiteRequest } from '~/lib/po-automation/same-origin';
import { getPoAutomationStatus } from '~/lib/po-automation/status';

import { type ProxyFactory } from './compose-proxies';

const AGENT_PATH = /^\/po-agent(\/.*)?$/;
const GRAPHQL_PATH = /^\/po-agent\/graphql\/?$/;
const FORWARDED_REQUEST_HEADERS = ['accept', 'accept-language', 'content-type'];
const FORWARDED_RESPONSE_HEADERS = ['cache-control', 'content-type', 'retry-after'];
// A chat run is bounded by the agent's own run timeout; this is only a backstop.
const UPSTREAM_TIMEOUT_MS = 5 * 60 * 1000;

const bodySchema = z.object({
  query: z.string().min(1),
  variables: z.record(z.unknown()).default({}),
});

const pick = (source: Headers, names: string[]) => {
  const headers = new Headers();

  names.forEach((name) => {
    const value = source.get(name);

    if (value) {
      headers.set(name, value);
    }
  });

  return headers;
};

// The widget's account, upload and catalog queries, made as the signed-in buyer with the server's
// token: they read `customer`, which needs the Customer scope. The browser never holds a token.
const relayGraphql = async (request: Request, customerAccessToken?: string) => {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  const document = body.success ? parseAllowedPoAgentOperation(body.data.query) : null;

  if (!body.success || !document) {
    return NextResponse.json({ error: 'Operation not allowed' }, { status: 403 });
  }

  try {
    const response = await client.fetch({
      document,
      variables: body.data.variables,
      customerAccessToken,
      // GraphQL errors go back in the body, as the widget expects.
      errorPolicy: 'all',
      fetchOptions: { cache: 'no-store' },
    });

    return NextResponse.json(response);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('PO agent GraphQL request failed', error);

    return NextResponse.json({ error: 'Bad Gateway' }, { status: 502 });
  }
};

// The chat, forwarded to the agent under /po-agent on the channel's canonical host, as on Stencil.
// Nothing from the browser but the content headers goes on: no cookies, Origin or token.
const relayAgent = async (request: Request, upstreamUrl: URL, customerAccessToken?: string) => {
  const headers = pick(request.headers, FORWARDED_REQUEST_HEADERS);

  headers.set('accept-encoding', 'identity');

  if (customerAccessToken) {
    headers.set('x-bc-customer-access-token', customerAccessToken);
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer(),
      redirect: 'manual',
      cache: 'no-store',
      // Not request.signal: it can fire when the proxy returns, which would cut a stream still being
      // piped. A browser that disconnects cancels the returned body, which cancels this fetch.
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const responseHeaders = pick(upstream.headers, FORWARDED_RESPONSE_HEADERS);

    // A chat run streams: each event must reach the browser as it is written.
    if (responseHeaders.get('content-type')?.includes('text/event-stream')) {
      responseHeaders.set('cache-control', 'no-cache, no-transform');
      responseHeaders.set('x-accel-buffering', 'no');
    }

    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    // Never the token or a body: they hold the buyer's documents.
    // eslint-disable-next-line no-console
    console.error(`PO agent proxy failed to reach ${upstreamUrl.origin}`, error);

    return NextResponse.json({ error: 'Bad Gateway' }, { status: 502 });
  }
};

// The PO Automation widget's calls under /po-agent. The agent lives on the channel's canonical host, which
// a Catalyst page cannot reach from the browser, and both it and the widget's GraphQL need the buyer's
// customer access token, which only the server holds.
export const withPoAgent: ProxyFactory = (next) => {
  return async (request, event) => {
    const { pathname, search } = request.nextUrl;

    // Off unless the widget is configured and the merchant turned PO Automation on for the channel
    // (cached, fails closed): a store without it sees no change at all.
    if (!AGENT_PATH.test(pathname) || !(await getPoAutomationStatus())) {
      return next(request, event);
    }

    if (isCrossSiteRequest(request)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const storeHash = process.env.BIGCOMMERCE_STORE_HASH;
    const channelId = getChannelIdFromLocale();

    if (!storeHash || !channelId) {
      return NextResponse.json({ error: 'Bad Gateway' }, { status: 502 });
    }

    // Upstream answers a trailing slash with a redirect to the bare path, so it never gets one.
    const upstreamUrl = new URL(
      pathname.replace(/\/+$/, ''),
      buildChannelOrigin(storeHash, channelId),
    );

    upstreamUrl.search = search;

    return auth(async (req) => {
      const customerAccessToken = req.auth?.user?.customerAccessToken;

      return GRAPHQL_PATH.test(pathname)
        ? relayGraphql(req, customerAccessToken)
        : relayAgent(req, upstreamUrl, customerAccessToken);
      // @ts-expect-error auth() overload expects middleware return type, but we return a Response directly for the proxy
    })(request, event);
  };
};
