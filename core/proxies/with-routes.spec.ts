import { BigCommerceAPIError } from '@bigcommerce/catalyst-client';
import { NextFetchEvent } from 'next/dist/server/web/spec-extension/fetch-event';
import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { kvKey, STORE_STATUS_KEY } from '~/lib/kv/keys';

import { defaultRouteInfoKeys, withRoutes } from './with-routes';

const kvStore = new Map<string, unknown>();
const kvMget = vi.fn((...keys: string[]) =>
  Promise.resolve(keys.map((key) => kvStore.get(key) ?? null)),
);
const kvSet = vi.fn((key: string, value: unknown) => {
  kvStore.set(key, value);

  return Promise.resolve(value);
});

vi.mock('~/lib/kv', () => ({
  kv: {
    get: (key: string) => kvMget(key).then(([value]) => value ?? null),
    mget: (...keys: string[]) => kvMget(...keys),
    set: (key: string, value: unknown) => kvSet(key, value),
  },
}));

const clientFetch = vi.fn((options: { variables?: { path?: string } }) =>
  Promise.resolve(
    options.variables?.path
      ? { data: { site: { route: { redirect: null, node: null } } } }
      : { data: { site: { settings: { status: 'LAUNCHED' } } } },
  ),
);

vi.mock('~/client', () => ({
  client: { fetch: (options: { variables?: { path?: string } }) => clientFetch(options) },
}));

let customerAccessToken: string | undefined;

vi.mock('~/auth', () => ({
  auth:
    (handler: (req: NextRequest & { auth: unknown }) => Promise<Response>) => (req: NextRequest) =>
      handler(Object.assign(req, { auth: { user: { customerAccessToken } } })),
}));

const proxy = withRoutes(() => NextResponse.next());
const channelId = '2';
const statusKey = kvKey(STORE_STATUS_KEY, channelId);

const run = (path: string, localePrefix = '') => {
  const request = new NextRequest(`https://storefront.example.com${path}`, {
    headers: {
      'x-bc-locale': localePrefix ? localePrefix.slice(1) : 'en',
      'x-bc-locale-prefix': localePrefix,
      'x-bc-channel-id': channelId,
    },
  });

  return proxy(request, new NextFetchEvent({ request, page: '', context: undefined }));
};

const routeLookups = () => clientFetch.mock.calls.filter(([options]) => options.variables?.path);
const keysRead = () => kvMget.mock.calls.flat();
const keysWritten = () => kvSet.mock.calls.map(([key]) => key);

describe('withRoutes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    kvStore.clear();
    kvStore.set(statusKey, { status: 'LAUNCHED', expiryTime: Date.now() + 60_000 });
    customerAccessToken = undefined;
  });

  describe.each([
    ['a password reset link', '/change-password/?c=1&t=secret', ''],
    ['a password reset link without a trailing slash', '/change-password?c=1&t=secret', ''],
    ['a locale-prefixed password reset link', '/fr/change-password/?c=1&t=secret', '/fr'],
    ['a legacy password reset link', '/login/?action=change_password&c=1&t=secret', ''],
    [
      'a locale-prefixed legacy password reset link',
      '/fr/login?action=change_password&c=1&t=secret',
      '/fr',
    ],
    ['a login link', '/login/token/secret', ''],
    ['a locale-prefixed login link', '/fr/login/token/secret/', '/fr'],
  ])('%s', (_, path, localePrefix) => {
    it('skips the route lookup and its cache', async () => {
      const response = await run(path, localePrefix);

      expect(routeLookups()).toHaveLength(0);
      expect(keysRead()).toEqual([statusKey]);
      expect(keysWritten()).toEqual([]);
      expect(response?.headers.get('x-middleware-rewrite')).toBe(
        `https://storefront.example.com${localePrefix || '/en'}${path.slice(localePrefix.length)}`,
      );
    });

    it('skips the route lookup for logged-in customers', async () => {
      customerAccessToken = 'customer-token';

      await run(path, localePrefix);

      expect(routeLookups()).toHaveLength(0);
    });

    it('still shows the maintenance page', async () => {
      kvStore.set(statusKey, { status: 'MAINTENANCE', expiryTime: Date.now() + 60_000 });

      const response = await run(path, localePrefix);

      expect(response?.status).toBe(503);
      expect(response?.headers.get('x-middleware-rewrite')).toBe(
        `https://storefront.example.com/${localePrefix.slice(1) || 'en'}/maintenance`,
      );
    });
  });

  it.each(['/shoes/?t=1', '/login-help/', '/fr/change-password-tips/'])(
    'looks up and caches %s',
    async (path) => {
      const localePrefix = path.startsWith('/fr/') ? '/fr' : '';
      const lookupPath = path.slice(localePrefix.length);

      await run(path, localePrefix);

      expect(routeLookups()).toEqual([
        [expect.objectContaining({ variables: { path: lookupPath } })],
      ]);
      expect(keysWritten()).toEqual([kvKey(lookupPath, channelId)]);
    },
  );

  describe('defaultRouteInfoKeys', () => {
    beforeEach(() => {
      vi.stubEnv('BIGCOMMERCE_CHANNEL_ID', channelId);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    const request = (path: string) => new NextRequest(`https://storefront.example.com${path}`);

    it.each([
      '/shoes/?color=red&utm_source=ad',
      '/',
      '/login-help/',
      '/change-password/?c=1&t=secret',
    ])(
      'names the keys withRoutes reads for %s on the default channel with no prefix',
      async (path) => {
        await run(path);

        expect(defaultRouteInfoKeys(request(path))).toEqual(keysRead());
      },
    );

    it.each([
      '/fr/login/token/secret/',
      '/fr/change-password/?c=1&t=secret',
      '/a/b/login',
      '/en/%63hange-password/?c=1&t=secret',
      '/%6Cogin/token/secret',
    ])('leaves out the route key for %s, a credential path under some locale prefix', (path) => {
      expect(defaultRouteInfoKeys(request(path))).toEqual([statusKey]);
    });

    it('leaves out the route key for a path that cannot be decoded', () => {
      expect(defaultRouteInfoKeys(request('/shoes/%E0%A4%A'))).toEqual([statusKey]);
    });
  });

  it('shows the busy page when the route lookup is rate limited', async () => {
    clientFetch.mockRejectedValueOnce(new BigCommerceAPIError(429));

    const response = await run('/shoes/');

    expect(response?.status).toBe(503);
    expect(response?.headers.get('x-middleware-rewrite')).toBe(
      'https://storefront.example.com/busy/en',
    );
  });

  it('falls through when the route lookup fails for another reason', async () => {
    clientFetch.mockRejectedValueOnce(new BigCommerceAPIError(500));

    const response = await run('/shoes/');

    expect(response?.headers.get('x-middleware-rewrite')).toBe(
      'https://storefront.example.com/en/shoes/',
    );
  });
});
