// Matches `RATE_LIMITED_ERROR_DIGEST` from `@bigcommerce/catalyst-client`. Error boundaries are
// client components, and importing the package there would ship the whole API client to the browser.
export const RATE_LIMITED_ERROR_DIGEST = 'BIGCOMMERCE_RATE_LIMITED';
