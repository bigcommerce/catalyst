import { kv } from '~/lib/kv';
import { COOKIE_CONSENT_KEY, kvKey, LOCALE_CONFIG_KEY } from '~/lib/kv/keys';

import { type ProxyFactory } from './compose-proxies';
import { readsCookieConsentSetting } from './with-analytics-cookies';
import { defaultRouteInfoKeys } from './with-routes';

// Reads the KV keys the proxies below need in one round, so each finds its key
// in memory instead of waiting on its own read: the cookie consent setting
// (`withAnalyticsCookies`, when it reads it), the locale config (`withIntl`),
// and the route and store status (`withRoutes`).
//
// The route and status keys depend on the channel and locale prefix, which
// aren't resolved yet, so this reads the ones for the default channel and no
// prefix. They're read only when the consent or locale key has to be, so they
// never add a round. When they turn out to be the wrong keys, `withRoutes`
// reads its own, as it would without this.
export const withKvPrefetch: ProxyFactory = (next) => {
  return async (request, event) => {
    try {
      const required = [kvKey(LOCALE_CONFIG_KEY)];

      if (await readsCookieConsentSetting()) {
        required.push(kvKey(COOKIE_CONSENT_KEY));
      }

      await kv.prefetch(required, defaultRouteInfoKeys(request));
    } catch (error) {
      // Each proxy below reads its own key when memory doesn't hold it.
      // eslint-disable-next-line no-console
      console.error('Unable to prefetch KV keys', error);
    }

    return next(request, event);
  };
};
