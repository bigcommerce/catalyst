import { BigCommerceAPIError } from './api-error';
import { BigCommerceAuthError } from './gql-auth-error';
import { BigCommerceGQLError } from './gql-error';
import { InvalidStorefrontTokenError } from './invalid-storefront-token-error';
import { parseGraphQLError } from './lib/error';
import { looksLikeJwt } from './lib/storefront-token';
import { RetryBudget } from './retry-budget';
import { DocumentDecoration } from './types';
import { getOperationInfo } from './utils/getOperationName';
import { normalizeQuery } from './utils/normalizeQuery';
import { getBackendUserAgent } from './utils/userAgent';

export const graphqlApiDomain: string =
  process.env.BIGCOMMERCE_GRAPHQL_API_DOMAIN ?? 'mybigcommerce.com';

export const adminApiHostname: string =
  process.env.BIGCOMMERCE_ADMIN_API_HOST ?? 'api.bigcommerce.com';

interface Config<FetcherRequestInit extends RequestInit = RequestInit> {
  storeHash: string;
  storefrontToken: string;
  channelId?: string;
  platform?: string;
  backendUserAgentExtensions?: string;
  logger?: boolean;
  getChannelId?: (defaultChannelId: string) => Promise<string> | string;
  beforeRequest?: (
    fetchOptions?: FetcherRequestInit,
  ) => Promise<Partial<FetcherRequestInit> | undefined> | Partial<FetcherRequestInit> | undefined;
  onError?: (
    error: BigCommerceGQLError,
    queryType: 'query' | 'mutation' | 'subscription',
  ) => Promise<void> | void;
  /** Returns the budget for retry waits. Defaults to a new budget per request. */
  getRetryBudget?: () => RetryBudget;
}

interface BigCommerceResponseError {
  message: string;
  locations: Array<{
    line: number;
    column: number;
  }>;
  path: string[];
}

interface BigCommerceResponse<T> {
  data: T;
  errors?: BigCommerceResponseError[];
}

type GraphQLErrorPolicy = 'none' | 'all' | 'auth' | 'ignore';

const RETRY_DELAYS_MS = [100, 300];
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
// The store's rate limiter counts refused requests, so every retry can extend the block.
const RATE_LIMIT_MAX_ATTEMPTS = 2;
const RATE_LIMIT_BASE_DELAY_MS = 1000;

function isRateLimitError(error: unknown): error is BigCommerceAPIError {
  return error instanceof BigCommerceAPIError && error.status === 429;
}

function getRateLimitDelay(retryAfterMs: number | undefined, attemptNumber: number) {
  if (retryAfterMs !== undefined) {
    return retryAfterMs;
  }

  const ceiling = RATE_LIMIT_BASE_DELAY_MS * 2 ** (attemptNumber - 1);

  // Jitter keeps requests that were rate limited together from retrying together.
  return ceiling / 2 + Math.random() * (ceiling / 2);
}

// Returns how long to wait before retrying, or undefined when the error shouldn't be retried.
function getRetryDelay(error: unknown, attemptNumber: number) {
  if (isRateLimitError(error)) {
    return getRateLimitDelay(error.retryAfterMs, attemptNumber);
  }

  // undici reports dropped connections and network failures as a TypeError
  // ("fetch failed", or "terminated" when the body read is cut off).
  const isTransient =
    error instanceof BigCommerceAPIError
      ? RETRYABLE_STATUSES.has(error.status)
      : error instanceof TypeError;

  return isTransient ? (RETRY_DELAYS_MS[attemptNumber - 1] ?? 0) : undefined;
}

// Returns a key for requests that are safe to share with identical concurrent requests, or
// undefined for everything else: mutations, shopper-specific queries, requests that opted out of
// caching, requests with a signal (one caller aborting would fail the others), and bodies that
// aren't strings (a Blob or ArrayBuffer serializes as `{}`, so different bodies would match).
function getSharedRequestKey(
  url: string,
  requestInit: RequestInit,
  operationType: string,
  customerAccessToken?: string,
) {
  // Node's `RequestInit` types omit `cache` and `next`, which Next.js reads.
  const {
    headers,
    signal,
    ...options
  }: RequestInit & { cache?: string; next?: { revalidate?: number | false } } = requestInit;

  if (
    operationType !== 'query' ||
    customerAccessToken ||
    signal ||
    typeof options.body !== 'string' ||
    options.cache === 'no-store' ||
    options.cache === 'no-cache' ||
    options.next?.revalidate === 0
  ) {
    return undefined;
  }

  try {
    return JSON.stringify([url, Array.from(new Headers(headers).entries()), options]);
  } catch {
    // Options that can't be serialized can't be compared, so the request isn't shared.
    return undefined;
  }
}

// Rejects with the abort reason as soon as the request is cancelled, instead of waiting out the delay.
function backoff(ms: number, signal: AbortSignal | null | undefined) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);

      const reason: unknown = signal?.reason;

      reject(reason instanceof Error ? reason : new DOMException('Aborted', 'AbortError'));
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function describeTransientError(error: unknown) {
  if (error instanceof BigCommerceAPIError) {
    return `HTTP ${error.status}`;
  }

  const message = error instanceof Error ? error.message : String(error);
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  const code =
    cause && typeof cause === 'object' && 'code' in cause && typeof cause.code === 'string'
      ? cause.code
      : undefined;

  return code ? `${message} (${code})` : message;
}

async function withRetries<T>(
  maxAttempts: number,
  budget: RetryBudget,
  signal: AbortSignal | null | undefined,
  operationLabel: string,
  attempt: () => Promise<T>,
): Promise<T> {
  for (let attemptNumber = 1; ; attemptNumber += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await attempt();
    } catch (error) {
      const attemptLimit = isRateLimitError(error)
        ? Math.min(maxAttempts, RATE_LIMIT_MAX_ATTEMPTS)
        : maxAttempts;
      const delay =
        attemptNumber < attemptLimit && !signal?.aborted
          ? getRetryDelay(error, attemptNumber)
          : undefined;

      if (delay === undefined || !budget.take(delay)) {
        throw error;
      }

      // Recovered failures would otherwise leave no trace of how often the API is failing.
      // eslint-disable-next-line no-console
      console.warn(
        `[BigCommerce] Retrying ${operationLabel} after ${describeTransientError(error)} (attempt ${attemptNumber + 1} of ${attemptLimit})`,
      );

      // eslint-disable-next-line no-await-in-loop
      await backoff(delay, signal);
    }
  }
}

class Client<FetcherRequestInit extends RequestInit = RequestInit> {
  private backendUserAgent: string;
  private readonly defaultChannelId: string;
  private getChannelId: (defaultChannelId: string) => Promise<string> | string;
  private beforeRequest?: (
    fetchOptions?: FetcherRequestInit,
  ) => Promise<Partial<FetcherRequestInit> | undefined> | Partial<FetcherRequestInit> | undefined;
  private onError?: (
    error: BigCommerceGQLError,
    queryType: 'query' | 'mutation' | 'subscription',
  ) => Promise<void> | void;

  private trustedProxySecret = process.env.BIGCOMMERCE_TRUSTED_PROXY_SECRET;

  // Next.js only dedupes fetches within one render, so without this a cache miss under load
  // sends one request per shopper instead of one per server instance.
  private readonly inFlightRequests = new Map<string, Promise<string>>();

  constructor(private config: Config<FetcherRequestInit>) {
    if (!config.channelId) {
      throw new Error('Client configuration must include a channelId.');
    }

    this.defaultChannelId = config.channelId;
    this.backendUserAgent = getBackendUserAgent(config.platform, config.backendUserAgentExtensions);

    this.getChannelId =
      config.getChannelId ??
      function defaultChannelIdFn(defaultChannelId) {
        return defaultChannelId;
      };

    this.beforeRequest = config.beforeRequest;
    this.onError = config.onError;
  }

  // Overload for documents that require variables
  async fetch<TResult, TVariables extends Record<string, unknown>>(config: {
    document: DocumentDecoration<TResult, TVariables>;
    variables: TVariables;
    customerAccessToken?: string;
    fetchOptions?: FetcherRequestInit;
    channelId?: string;
    errorPolicy?: GraphQLErrorPolicy;
    validateCustomerAccessToken?: boolean;
  }): Promise<BigCommerceResponse<TResult>>;

  // Overload for documents that do not require variables
  async fetch<TResult>(config: {
    document: DocumentDecoration<TResult, Record<string, never>>;
    variables?: undefined;
    customerAccessToken?: string;
    fetchOptions?: FetcherRequestInit;
    channelId?: string;
    errorPolicy?: GraphQLErrorPolicy;
    validateCustomerAccessToken?: boolean;
  }): Promise<BigCommerceResponse<TResult>>;

  async fetch<TResult, TVariables>({
    document,
    variables,
    customerAccessToken,
    fetchOptions = {} as FetcherRequestInit,
    channelId,
    errorPolicy = 'none',
    validateCustomerAccessToken = true,
  }: {
    document: DocumentDecoration<TResult, TVariables>;
    variables?: TVariables;
    customerAccessToken?: string;
    fetchOptions?: FetcherRequestInit;
    channelId?: string;
    errorPolicy?: GraphQLErrorPolicy;
    validateCustomerAccessToken?: boolean;
  }): Promise<BigCommerceResponse<TResult>> {
    const { headers = {}, ...rest } = fetchOptions;
    const query = normalizeQuery(document);
    const log = this.requestLogger(query);
    const operationInfo = getOperationInfo(query);

    const graphqlUrl = await this.getGraphQLEndpoint(
      channelId,
      operationInfo.name,
      operationInfo.type,
    );
    const { headers: additionalFetchHeaders = {}, ...additionalFetchOptions } =
      (await this.beforeRequest?.(fetchOptions)) ?? {};

    // Build headers via a Headers object so that case-insensitive overrides work as expected.
    const requestHeaders = new Headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.storefrontToken}`,
      'User-Agent': this.backendUserAgent,
    });

    if (customerAccessToken) {
      requestHeaders.set('X-Bc-Customer-Access-Token', customerAccessToken);
    }

    if (validateCustomerAccessToken) {
      requestHeaders.set('X-Bc-Error-On-Invalid-Customer-Access-Token', 'true');
    }

    if (this.trustedProxySecret) {
      requestHeaders.set('X-BC-Trusted-Proxy-Secret', this.trustedProxySecret);
    }

    new Headers(additionalFetchHeaders).forEach((value, key) => {
      requestHeaders.set(key, value);
    });

    new Headers(headers).forEach((value, key) => {
      requestHeaders.set(key, value);
    });

    const requestInit: RequestInit = {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify({
        query,
        ...(variables && { variables }),
      }),
      ...additionalFetchOptions,
      ...rest,
    };

    // Mutations aren't idempotent, so only queries are retried.
    const maxAttempts = operationInfo.type === 'query' ? RETRY_DELAYS_MS.length + 1 : 1;

    const operationLabel = `${operationInfo.type} ${operationInfo.name ?? 'anonymous'}`;

    const retryBudget = this.config.getRetryBudget?.() ?? new RetryBudget();

    const sendAttempt = async () => {
      const response = await fetch(graphqlUrl, requestInit);

      if (!response.ok) {
        if (response.status === 401 && !looksLikeJwt(this.config.storefrontToken)) {
          throw new InvalidStorefrontTokenError(response.status);
        }

        throw await BigCommerceAPIError.createFromResponse(response);
      }

      log(response);

      // A connection dropped mid-response fails here, so the body read is part of the attempt.
      return response.text();
    };

    const sharedRequestKey = getSharedRequestKey(
      graphqlUrl,
      requestInit,
      operationInfo.type,
      customerAccessToken,
    );

    // Only single attempts are shared, so each caller still retries within its own retry budget.
    const body = await withRetries(
      maxAttempts,
      retryBudget,
      requestInit.signal,
      operationLabel,
      () => (sharedRequestKey ? this.shareRequest(sharedRequestKey, sendAttempt) : sendAttempt()),
    );

    // Each caller parses its own copy, so callers sharing a request can't mutate each other's data.
    const result = JSON.parse(body) as BigCommerceResponse<TResult>;

    const { errors, ...data } = result;

    // If errorPolicy is 'none', we throw an error if there are any errors
    if (errorPolicy === 'none' && errors) {
      const error = parseGraphQLError(errors);

      await this.onError?.(error, operationInfo.type);

      throw error;
    }

    if (errorPolicy === 'auth' && errors) {
      const error = parseGraphQLError(errors);

      if (error instanceof BigCommerceAuthError) {
        await this.onError?.(error, operationInfo.type);

        throw error;
      }
    }

    // If errorPolicy is 'ignore', we return the data and ignore the errors
    if (errorPolicy === 'ignore') {
      return data;
    }

    // If errorPolicy is 'all', we return the errors with the data
    return result;
  }

  async fetchSitemapIndex(channelId?: string): Promise<string> {
    const sitemapIndexUrl = `${await this.getCanonicalUrl(channelId)}/xmlsitemap.php`;

    const response = await fetch(sitemapIndexUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/xml',
        'Content-Type': 'application/xml',
        'User-Agent': this.backendUserAgent,
        ...(this.trustedProxySecret && { 'X-BC-Trusted-Proxy-Secret': this.trustedProxySecret }),
      },
    });

    if (!response.ok) {
      throw new Error(`Unable to get Sitemap Index: ${response.statusText}`);
    }

    return response.text();
  }

  /**
   * The BigCommerce-managed storefront URL for a channel, e.g.
   * `https://store-abc123-1.mybigcommerce.com`.
   * @param {string} [channelId] - Defaults to the channel the client resolves for the request.
   * @returns {Promise<string>} The URL, without a trailing slash.
   */
  async getCanonicalUrl(channelId?: string): Promise<string> {
    const resolvedChannelId = channelId ?? (await this.getChannelId(this.defaultChannelId));

    return `https://store-${this.config.storeHash}-${resolvedChannelId}.${graphqlApiDomain}`;
  }

  // Joins an identical request that is already in flight, or starts one that later callers can join.
  // A caller that joins never calls `fetch`, so Next.js skips its per-request handling: draft mode
  // and tags revalidated earlier in that request don't bypass the cache, and its revalidate and
  // tags aren't recorded.
  private shareRequest(key: string, sendAttempt: () => Promise<string>) {
    const inFlight = this.inFlightRequests.get(key);

    if (inFlight) {
      return inFlight;
    }

    const request = sendAttempt().finally(() => {
      this.inFlightRequests.delete(key);
    });

    this.inFlightRequests.set(key, request);

    return request;
  }

  private async getGraphQLEndpoint(
    channelId?: string,
    operationName?: string,
    operationType?: string,
  ) {
    const baseUrl = new URL(`${await this.getCanonicalUrl(channelId)}/graphql`);

    if (operationName) {
      baseUrl.searchParams.set('operation', operationName);
    }

    if (operationType) {
      baseUrl.searchParams.set('type', operationType);
    }

    return baseUrl.toString();
  }

  private requestLogger(document: string) {
    if (!this.config.logger) {
      return () => {
        // noop
      };
    }

    const { name, type } = getOperationInfo(document);

    const timeStart = performance.now();

    return (response: Response) => {
      const timeEnd = performance.now();
      const duration = (timeEnd - timeStart).toFixed(2);

      const complexity = response.headers.get('x-bc-graphql-complexity');

      // eslint-disable-next-line no-console
      console.log(
        `[BigCommerce] ${type} ${name ?? 'anonymous'} - ${duration}ms - complexity ${complexity ?? 'unknown'}`,
      );
    };
  }
}

export function createClient<FetcherRequestInit extends RequestInit = RequestInit>(
  config: Config<FetcherRequestInit>,
) {
  return new Client<FetcherRequestInit>(config);
}
