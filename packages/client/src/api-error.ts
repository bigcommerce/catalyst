/**
 * The `digest` of a rate-limited (429) `BigCommerceAPIError`. Next.js passes `digest` to error
 * boundaries, even in production, where it strips error messages.
 */
export const RATE_LIMITED_ERROR_DIGEST = 'BIGCOMMERCE_RATE_LIMITED';

export class BigCommerceAPIError extends Error {
  readonly digest?: string;

  constructor(
    public status: number,
    public graphqlErrors: unknown[] = [],
    /** The delay the API asked for, from `Retry-After` or `X-Rate-Limit-Time-Reset-Ms`. */
    public retryAfterMs?: number,
  ) {
    const message = `
    BigCommerce API returned ${status}
    ${graphqlErrors.map((error) => JSON.stringify(error, null, 2)).join('\n')}
    `;

    super(message);
    this.name = 'BigCommerceAPIError';

    if (status === 429) {
      this.digest = RATE_LIMITED_ERROR_DIGEST;
    }
  }

  static async createFromResponse(response: Response) {
    // The store's rate limiter sends only X-Rate-Limit-Time-Reset-Ms today.
    const retryAfterMs =
      parseRetryAfter(response.headers.get('Retry-After')) ??
      parseMilliseconds(response.headers.get('X-Rate-Limit-Time-Reset-Ms'));

    try {
      const errorResponse: unknown = await response.json();

      assertIsErrorResponse(errorResponse);

      return new BigCommerceAPIError(response.status, errorResponse.errors, retryAfterMs);
    } catch {
      return new BigCommerceAPIError(response.status, [], retryAfterMs);
    }
  }
}

// Retry-After is either a number of seconds or an HTTP date.
function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }

  const trimmed = value.trim();

  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }

  // HTTP dates name the day and month; without this, Date.parse accepts values like "-5" or "0.5".
  if (!/[a-z]/i.test(trimmed)) {
    return undefined;
  }

  const date = Date.parse(trimmed);

  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function parseMilliseconds(value: string | null): number | undefined {
  const trimmed = value?.trim();

  return trimmed && /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

function assertIsErrorResponse(value: unknown): asserts value is { errors: unknown[] } {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Expected maybeError to be an object');
  }

  if (!('errors' in value)) {
    throw new Error('Expected maybeError to have an errors property');
  }
}
