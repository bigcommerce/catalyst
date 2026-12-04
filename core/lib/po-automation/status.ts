import { z } from 'zod';

import { getChannelIdFromLocale } from '~/channels.config';
import { buildChannelOrigin } from '~/lib/bigcommerce-origin';

import { getManifestUrl } from './manifest-url';

const STATUS_TIMEOUT_MS = 3000;
const DEFAULT_TTL_MS = 300 * 1000;
const FAILURE_TTL_MS = 30 * 1000;
const MAX_TTL_MS = 3600 * 1000;

const statusSchema = z.object({ enabled: z.boolean() });

interface CacheEntry {
  enabled: boolean;
  expiresAt: number;
}

// One copy per runtime: the proxy and the server components are bundled separately, so each keeps its
// own cache. Next's fetch cache is not relied on, because it may not apply inside the proxy.
const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<boolean>>();

const ttlFrom = (response: Response): number => {
  const cacheControl = response.headers.get('cache-control') ?? '';

  if (/no-store|no-cache/i.test(cacheControl)) {
    return FAILURE_TTL_MS;
  }

  const maxAge = /max-age=(\d+)/i.exec(cacheControl)?.[1];

  return maxAge === undefined ? DEFAULT_TTL_MS : Math.min(Number(maxAge) * 1000, MAX_TTL_MS);
};

const statusUrl = (): string | null => {
  const storeHash = process.env.BIGCOMMERCE_STORE_HASH;
  const channelId = getChannelIdFromLocale();

  if (!storeHash || !channelId) {
    return null;
  }

  // The trailing slash is part of the route.
  return `${buildChannelOrigin(storeHash, channelId)}/po-agent/status/`;
};

const fetchStatus = async (url: string): Promise<CacheEntry> => {
  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'manual',
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    });

    if (!response.ok) {
      return { enabled: false, expiresAt: Date.now() + FAILURE_TTL_MS };
    }

    const { enabled } = statusSchema.parse(await response.json());

    return { enabled, expiresAt: Date.now() + ttlFrom(response) };
  } catch {
    return { enabled: false, expiresAt: Date.now() + FAILURE_TTL_MS };
  }
};

// Whether the merchant turned PO Automation on for this channel in the control panel.
// Fails closed: any error, timeout, non-200 or malformed body counts as disabled.
export const getPoAutomationStatus = async (): Promise<boolean> => {
  // Without a widget manifest URL the chat is off, so there is nothing to ask the status route about.
  if (!getManifestUrl()) {
    return false;
  }

  const url = statusUrl();

  if (!url) {
    return false;
  }

  const cached = cache.get(url);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.enabled;
  }

  const pending = inFlight.get(url);

  if (pending) {
    return pending;
  }

  const request = fetchStatus(url)
    .then((entry) => {
      cache.set(url, entry);

      return entry.enabled;
    })
    .finally(() => {
      inFlight.delete(url);
    });

  inFlight.set(url, request);

  return request;
};

export const resetPoAutomationStatusCache = (): void => {
  cache.clear();
  inFlight.clear();
};
