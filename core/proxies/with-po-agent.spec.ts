import { NextFetchEvent } from 'next/dist/server/web/spec-extension/fetch-event';
import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withPoAgent } from './with-po-agent';

const ORIGIN = 'https://storefront.example.com';

const clientFetch = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const session = vi.hoisted((): { customerAccessToken?: string } => ({
  customerAccessToken: 'customer-token',
}));

vi.mock('~/client', () => ({
  client: { fetch: (...args: unknown[]) => clientFetch(...args) },
}));

vi.mock('~/auth', () => ({
  auth:
    (handler: (req: NextRequest & { auth: unknown }) => Promise<Response>) => (req: NextRequest) =>
      handler(Object.assign(req, { auth: { user: { ...session } } })),
}));

vi.mock('~/channels.config', () => ({ getChannelIdFromLocale: () => '1' }));

const getPoAgentStatus = vi.fn<() => Promise<boolean>>();

vi.mock('~/lib/po-agent/status', () => ({ getPoAgentStatus: () => getPoAgentStatus() }));

const upstreamFetch = vi.fn<typeof fetch>();
const next = vi.fn(() => NextResponse.next());
const proxy = withPoAgent(next);
const event = new NextFetchEvent({
  request: new NextRequest(ORIGIN),
  page: '',
  context: undefined,
});

const request = (path: string, body = '{}', headers: Record<string, string> = {}) =>
  new NextRequest(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
    body,
  });

const graphql = (query: string) => request('/po-agent/gql/', JSON.stringify({ query }));

describe('withPoAgent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('PO_AGENT_MANIFEST_URL', 'https://cdn.example.com/manifest.json');
    vi.stubEnv('BIGCOMMERCE_STORE_HASH', 'abc123');
    vi.stubGlobal('fetch', upstreamFetch);
    session.customerAccessToken = 'customer-token';
    getPoAgentStatus.mockResolvedValue(true);
    clientFetch.mockResolvedValue({ data: { customer: { entityId: 1 } } });
    upstreamFetch.mockResolvedValue(
      new Response('data: {}\n\n', { headers: { 'content-type': 'text/event-stream' } }),
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('passes through requests outside /po-agent, without asking for the status', async () => {
    await proxy(request('/graphql'), event);

    expect(next).toHaveBeenCalled();
    expect(getPoAgentStatus).not.toHaveBeenCalled();
  });

  it('passes through /po-agent while PO Automation is off', async () => {
    getPoAgentStatus.mockResolvedValue(false);

    await proxy(request('/po-agent/agui'), event);

    expect(next).toHaveBeenCalled();
    expect(upstreamFetch).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'https://evil.example.com' },
  ])('refuses a cross-site request (%o)', async (headers) => {
    const response = await proxy(request('/po-agent/agui', '{}', headers), event);

    expect(response?.status).toBe(403);
    expect(upstreamFetch).not.toHaveBeenCalled();
  });

  it('forwards the chat to the canonical host with the customer access token only', async () => {
    const response = await proxy(
      request('/po-agent/agui/', '{"threadId":"t1"}', {
        cookie: 'session=1',
        authorization: 'Bearer browser-token',
      }),
      event,
    );
    const [url, init] = upstreamFetch.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);

    expect(url instanceof URL ? url.href : url).toBe(
      'https://store-abc123-1.mybigcommerce.com/po-agent/agui',
    );
    expect(headers.get('x-bc-customer-access-token')).toBe('customer-token');
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('authorization')).toBe(false);
    expect(response?.headers.get('x-accel-buffering')).toBe('no');
    await expect(response?.text()).resolves.toBe('data: {}\n\n');
  });

  it('sends no customer access token for a guest', async () => {
    session.customerAccessToken = undefined;

    await proxy(request('/po-agent/agui'), event);

    const headers = new Headers(upstreamFetch.mock.calls[0]?.[1]?.headers);

    expect(headers.has('x-bc-customer-access-token')).toBe(false);
  });

  it('answers 502 when the agent cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    upstreamFetch.mockRejectedValue(new Error('connect ECONNREFUSED'));

    const response = await proxy(request('/po-agent/agui'), event);

    expect(response?.status).toBe(502);
  });

  it('relays a widget GraphQL operation as the buyer', async () => {
    const response = await proxy(graphql('query PoUploadAccess { customer { entityId } }'), event);

    await expect(response?.json()).resolves.toEqual({ data: { customer: { entityId: 1 } } });
    expect(clientFetch).toHaveBeenCalledWith(
      expect.objectContaining({ customerAccessToken: 'customer-token', errorPolicy: 'all' }),
    );
    expect(upstreamFetch).not.toHaveBeenCalled();
  });

  it('no longer relays the old /po-agent/graphql path as GraphQL', async () => {
    const response = await proxy(graphql('query PoUploadAccess { customer { entityId } }'), event);

    expect(response?.status).toBe(200);
    expect(clientFetch).toHaveBeenCalledTimes(1);

    clientFetch.mockClear();
    upstreamFetch.mockClear();

    await proxy(request('/po-agent/graphql/', JSON.stringify({ query: 'query X { a }' })), event);

    expect(clientFetch).not.toHaveBeenCalled();
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'an operation outside what the widget may do',
      JSON.stringify({ query: 'query X { node(id: "1") { id } }' }),
    ],
    ['a body that is not JSON', 'nope'],
  ])('refuses %s', async (_, body) => {
    const response = await proxy(request('/po-agent/gql', body), event);

    expect(response?.status).toBe(403);
    expect(clientFetch).not.toHaveBeenCalled();
  });
});
