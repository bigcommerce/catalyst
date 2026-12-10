import { NextFetchEvent } from 'next/dist/server/web/spec-extension/fetch-event';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withAnalyticsCookies } from './with-analytics-cookies';

const sendVisitStartedEvent = vi.fn<(...args: unknown[]) => Promise<void>>();
const setVisitIdCookie = vi.fn<(visitId: string) => Promise<void>>();
const deleteVisitIdCookie = vi.fn<() => Promise<void>>();

vi.mock('~/lib/analytics/bigcommerce', () => ({
  deleteProductViewsCookie: vi.fn(),
  deleteVisitIdCookie: () => deleteVisitIdCookie(),
  deleteVisitorIdCookie: vi.fn(),
  getProductViewsCookie: vi.fn(),
  getVisitIdCookie: vi.fn(),
  getVisitorIdCookie: vi.fn(),
  setProductViewsCookie: vi.fn(),
  setVisitIdCookie: (visitId: string) => setVisitIdCookie(visitId),
  setVisitorIdCookie: vi.fn(),
}));

vi.mock('~/lib/analytics/bigcommerce/data-events', () => ({
  sendVisitStartedEvent: (...args: unknown[]) => sendVisitStartedEvent(...args),
}));

vi.mock('~/lib/consent-manager/has-consent-for', () => ({
  getConsentDecision: () => Promise.resolve('granted'),
}));

const navigation = (headers: Record<string, string> = {}) =>
  new NextRequest('https://storefront.example.com/fr/', {
    headers: {
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'document',
      ...headers,
    },
  });

const run = (next: (request: NextRequest) => NextResponse, request = navigation()) =>
  withAnalyticsCookies(next)(
    request,
    new NextFetchEvent({ request, page: '', context: undefined }),
  );

// Stand-ins for the rest of the chain: `withChannelId` resolving the locale's
// channel, and `withIntl` redirecting before it runs.
const resolveChannel = (request: NextRequest) => {
  request.headers.set('x-bc-channel-id', '2');

  return NextResponse.next();
};
const redirectLocale = () => NextResponse.redirect('https://storefront.example.com/fr/');

describe('withAnalyticsCookies', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends a new visit to the channel resolved for the locale', async () => {
    await run(resolveChannel);

    expect(setVisitIdCookie).toHaveBeenCalledOnce();
    expect(sendVisitStartedEvent).toHaveBeenCalledWith(expect.objectContaining({ channelId: '2' }));
    expect(deleteVisitIdCookie).not.toHaveBeenCalled();
  });

  it('leaves a visit that starts on a locale redirect to the redirected request', async () => {
    const response = await run(redirectLocale);

    expect(response?.status).toBe(307);
    expect(sendVisitStartedEvent).not.toHaveBeenCalled();
    expect(deleteVisitIdCookie).toHaveBeenCalledOnce();
  });

  it('ignores a channel header sent by the client', async () => {
    await run(redirectLocale, navigation({ 'x-bc-channel-id': '999' }));

    expect(sendVisitStartedEvent).not.toHaveBeenCalled();
  });
});
