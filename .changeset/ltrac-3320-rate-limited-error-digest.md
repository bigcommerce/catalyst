---
"@bigcommerce/catalyst-client": patch
---

Give rate-limited (429) `BigCommerceAPIError`s the `digest` `RATE_LIMITED_ERROR_DIGEST`, so Next.js error boundaries can recognize them in production.
