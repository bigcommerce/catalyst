import { z } from 'zod';

import { UserActionableError } from './errors';

// BigCommerce APIs surface errors as an RFC-7807-ish envelope:
// `{ title, detail, errors: { <field>: <message> } }`. We prefer the server's
// own prose over anything we could invent, so callers show the API's reason
// verbatim when it's available.
const apiErrorBodySchema = z.object({
  title: z.string().optional(),
  detail: z.string().optional(),
  errors: z.record(z.string(), z.string()).optional(),
});

// Curated copy for when the response has no usable body. api-proxy (the API
// gateway) returns the v3 envelope for most failures, but some of its own
// rejections (rate limits, the flag-gated 404) carry no body at all, so every
// status it can emit needs sensible copy of its own.
//
// Status meanings, as emitted by api-proxy:
//  - 400/422  invalid input (422 also covers gRPC INVALID_ARGUMENT upstream)
//  - 401      token rejected (handled by `assertAuthorized`, not here)
//  - 403      the token lacks a scope required by the endpoint
//  - 404      resource missing, OR the endpoint's feature flag is off (empty body)
//  - 409      resource already exists
//  - 412      upstream FAILED_PRECONDITION
//  - 423      store suspended / under maintenance / trial expired
//  - 429      store, endpoint or concurrency rate limit exceeded
//  - 501      upstream UNIMPLEMENTED
//  - 502/504  upstream error, or auth/upstream timeout
const STATUS_FALLBACKS: Record<number, string> = {
  400: 'The request was invalid. Check your input and try again.',
  403: 'The request was forbidden. Your access token may be missing a required scope — re-run `catalyst auth login`, or add the scope to your API account.',
  404: 'The resource was not found, or this API is not enabled for your store. Check the identifiers you passed, and that --store-hash and --access-token belong to the same store. Contact support@bigcommerce.com if it needs to be enabled.',
  409: 'The request conflicts with the current state of the resource, for example it already exists.',
  412: 'The request cannot be processed in the current state of the resource.',
  422: 'The request could not be processed. Check your input and try again.',
  423: 'The store is currently unavailable — it may be suspended, under maintenance, or its trial may have expired. Contact BigCommerce support if this is unexpected.',
};
const FALLBACK_CLIENT_ERROR =
  'The request was rejected. Check your input — your access token may be missing a required scope, or the resource may not exist.';
const FALLBACK_SERVER_ERROR =
  'Something went wrong on our end. Please try again. If the issue persists, contact support.';
const SERVER_ERROR_FALLBACKS: Record<number, string> = {
  501: 'This operation is not supported yet.',
  502: 'The API gateway could not get a valid response from an upstream service. Please try again. If the issue persists, contact support.',
  504: 'The API gateway timed out waiting for an upstream service. Please try again. If the issue persists, contact support.',
};

// How long the API asks us to wait on a 429, in seconds. api-proxy sends
// `X-Retry-After` (seconds) for store-level limits and
// `X-Rate-Limit-Time-Reset-Ms` with the standard rate-limit headers.
function retryAfterSeconds(response: Response): number | undefined {
  const retryAfter = Number(response.headers.get('X-Retry-After'));

  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.ceil(retryAfter);

  const resetMs = Number(response.headers.get('X-Rate-Limit-Time-Reset-Ms'));

  if (Number.isFinite(resetMs) && resetMs > 0) return Math.ceil(resetMs / 1000);

  return undefined;
}

function rateLimitMessage(response: Response): string {
  const seconds = retryAfterSeconds(response);

  return seconds
    ? `Too many requests. Wait ${seconds} second${seconds === 1 ? '' : 's'} and try again.`
    : 'Too many requests. Wait a moment and try again.';
}

function fallbackMessage(response: Response): string {
  if (response.status === 429) return rateLimitMessage(response);

  if (response.status >= 500) {
    return SERVER_ERROR_FALLBACKS[response.status] ?? FALLBACK_SERVER_ERROR;
  }

  return STATUS_FALLBACKS[response.status] ?? FALLBACK_CLIENT_ERROR;
}

// Pulls a human-readable message out of a parsed API error body, preferring the
// most specific prose the server gave us: its `detail`, then `title`, enriched
// with any field-level `errors`. Returns undefined when the body doesn't match
// the envelope (empty, HTML, plain text, or already-consumed).
export function extractApiErrorMessage(body: unknown): string | undefined {
  const parsed = apiErrorBodySchema.safeParse(body);

  if (!parsed.success) return undefined;

  const { title, detail, errors } = parsed.data;
  const fieldErrors =
    errors && Object.keys(errors).length > 0
      ? Object.entries(errors)
          .map(([field, message]) => `${field}: ${message}`)
          .join('; ')
      : undefined;

  const headline = detail ?? title;

  if (headline && fieldErrors) return `${headline} (${fieldErrors})`;

  return headline ?? fieldErrors;
}

// Turns a non-OK `Response` into a readable error to throw. Reads the body once
// (safely — a malformed or empty body never throws) and prefers the API's own
// message; otherwise it falls back to curated copy for the status class.
//
// The 4xx/5xx split decides the *type*, which the top-level handler in
// `index.ts` keys off: a 4xx is a clear, user-actionable response, so it throws
// `UserActionableError` and the handler drops the "share your Correlation ID
// with support" bug-report framing; a 5xx is a server-side failure worth
// escalating, so it stays a plain `Error` and keeps that framing.
//
// Returns the error rather than throwing so call sites read
// `throw await httpError(response, 'Failed to fetch projects')` and TypeScript
// still sees the throw for control-flow narrowing.
export async function httpError(response: Response, action: string): Promise<Error> {
  const body: unknown = await response.json().catch(() => null);
  const isServerError = response.status >= 500;
  const detail = extractApiErrorMessage(body) ?? fallbackMessage(response);
  const message = `${action}: ${detail}`;

  return isServerError ? new Error(message) : new UserActionableError(message);
}

// api-proxy gates whole endpoints behind a feature flag. When the flag is off
// it answers with a bare 404 — no JSON envelope — because, to the caller, the
// route simply doesn't exist. A genuine "resource not found" from a controller
// always carries the envelope, so an empty 404 body is the flag-off signal.
// Reads a clone so the caller can still consume the body.
export async function isEndpointNotEnabled(response: Response): Promise<boolean> {
  if (response.status !== 404) return false;

  const text = await response
    .clone()
    .text()
    .catch(() => '');

  return text.trim() === '';
}

// A 403 from api-proxy means the token authenticated but lacks a scope the
// endpoint requires ("You don't have a required scope to access the endpoint").
// It is NOT a feature-flag signal — that's the empty 404 above.
export function missingScopeError(apiName: string, scopes: string[]): UserActionableError {
  return new UserActionableError(
    `Your access token is missing a required scope for the ${apiName} API. ` +
      `Grant one of: ${scopes.join(', ')}.\n` +
      'Run `catalyst auth login` to get a token with the right scopes, or add them to your API account.',
  );
}

export function apiNotEnabledError(apiName: string): UserActionableError {
  return new UserActionableError(
    `${apiName} API not enabled for this store. Contact support@bigcommerce.com to enable it.`,
  );
}

// The gateway's own 403 is always the scope check, but it isn't the only source
// of a 403: an upstream service can answer one (gRPC PERMISSION_DENIED) with a
// reason of its own, and a WAF or proxy in front of the API can block a request
// with an HTML page. Only call it a scope problem when the body is empty or is
// the gateway's envelope without some other specific reason; anything else is
// left for the caller to surface.
async function isMissingScope(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;

  const text = await response
    .clone()
    .text()
    .catch(() => '');

  if (text.trim() === '') return true;

  let body: unknown;

  try {
    body = JSON.parse(text);
  } catch {
    return false;
  }

  const message = extractApiErrorMessage(body);

  return message === undefined || message === 'Forbidden' || /scope/i.test(message);
}

// Call right after `assertAuthorized`. Separates the two reasons an
// infrastructure endpoint can refuse an authenticated request — a missing
// scope (403) vs. the feature flag being off (empty 404) — so we never tell a
// user the API isn't enabled when it's really their token's scopes.
export async function assertInfrastructureApiAccess(
  response: Response,
  apiName: string,
  scopes: string[],
): Promise<void> {
  if (await isMissingScope(response)) {
    throw missingScopeError(apiName, scopes);
  }

  if (await isEndpointNotEnabled(response)) {
    throw apiNotEnabledError(apiName);
  }
}
