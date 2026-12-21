---
"@bigcommerce/catalyst-client": patch
---

Retry queries that are rate limited with a 429, once. The client waits for `Retry-After`, then `X-Rate-Limit-Time-Reset-Ms`, and backs off with jitter when neither is sent. Retry waits now draw from a `RetryBudget` (5 seconds by default); a wait the budget can't cover fails the request instead of stalling it. Pass `getRetryBudget` to `createClient` to share one budget across requests, such as every request in a render. Mutations are still never retried. `BigCommerceAPIError` now exposes the parsed delay as `retryAfterMs`.
