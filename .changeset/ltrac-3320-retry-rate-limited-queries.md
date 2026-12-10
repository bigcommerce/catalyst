---
"@bigcommerce/catalyst-client": patch
---

Retry queries that are rate limited with a 429. The client waits for the `Retry-After` header when it's present, and up to 5 seconds at most; a longer `Retry-After` fails the request right away. Without the header, it backs off exponentially with jitter. Mutations are still never retried. `BigCommerceAPIError` now exposes the parsed header as `retryAfterMs`.
