import { NextFetchEvent } from 'next/dist/server/web/spec-extension/fetch-event';
import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COOKIE_CONSENT_KEY, kvKey, LOCALE_CONFIG_KEY, STORE_STATUS_KEY } from '~/lib/kv/keys';

import { withKvPrefetch } from './with-kv-prefetch';

const prefetch = vi.fn<(required: string[], optional: string[]) => Promise<void>>(() =>
  Promise.resolve(),
);

vi.mock('~/lib/kv', () => ({
  kv: {
    prefetch: (required: string[], optional: string[]) => prefetch(required, optional),
  },
}));

let consentCookie: unknown = null;

vi.mock('~/lib/consent-manager/cookies/server', () => ({
  getConsentCookie: () => Promise.resolve(consentCookie),
}));

// `withRoutes` and `withAnalyticsCookies` are imported for their key helpers only.
vi.mock('~/auth', () => ({ auth: vi.fn() }));
vi.mock('~/client', () => ({ client: { fetch: vi.fn() } }));
vi.mock('~/lib/analytics/bigcommerce/data-events', () => ({
  sendProductViewedEvent: vi.fn(),
  sendVisitStartedEvent: vi.fn(),
}));

const next = vi.fn(() => NextResponse.next());
const proxy = withKvPrefetch(next);
const channelId = '2';
// Read when called: `kvKey` falls back to the channel stubbed in `beforeEach`.
const localeKey = () => kvKey(LOCALE_CONFIG_KEY);
const consentKey = () => kvKey(COOKIE_CONSENT_KEY);
const statusKey = kvKey(STORE_STATUS_KEY, channelId);

const run = (path: string) => {
  const request = new NextRequest(`https://storefront.example.com${path}`);

  return proxy(request, new NextFetchEvent({ request, page: '', context: undefined }));
};

describe('withKvPrefetch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('BIGCOMMERCE_CHANNEL_ID', channelId);
    vi.stubEnv('DISABLE_ANALYTICS', undefined);
    consentCookie = null;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads the locale config and consent setting, with the default route and status keys', async () => {
    await run('/shoes/');

    expect(prefetch).toHaveBeenCalledWith(
      [localeKey(), consentKey()],
      [kvKey('/shoes/', channelId), statusKey],
    );
    expect(next).toHaveBeenCalledOnce();
  });

  it('leaves out the consent setting when the shopper has a consent cookie', async () => {
    consentCookie = { 'c.measurement': true };

    await run('/shoes/');

    expect(prefetch).toHaveBeenCalledWith([localeKey()], expect.any(Array));
  });

  it('leaves out the consent setting when analytics are disabled', async () => {
    vi.stubEnv('DISABLE_ANALYTICS', 'true');

    await run('/shoes/');

    expect(prefetch).toHaveBeenCalledWith([localeKey()], expect.any(Array));
  });

  it('never reads a route key for a path that could carry credentials', async () => {
    await run('/fr/login/token/secret/');

    expect(prefetch).toHaveBeenCalledWith(expect.any(Array), [statusKey]);
  });

  it('continues the chain when the read fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    prefetch.mockRejectedValueOnce(new Error('KV unavailable'));

    const response = await run('/shoes/');

    expect(next).toHaveBeenCalledOnce();
    expect(response?.headers.get('x-middleware-next')).toBe('1');
    expect(error).toHaveBeenCalled();
  });
});
