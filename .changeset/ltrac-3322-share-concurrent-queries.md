---
"@bigcommerce/catalyst-client": patch
---

Share one request between identical queries that are in flight at the same time, so a cache miss under load reaches BigCommerce once per server instance instead of once per shopper. Only queries that can be cached are shared: mutations, queries with a customer access token, `no-store`, `no-cache` or `revalidate: 0` requests, and requests with an `AbortSignal` are always sent on their own. Each caller still gets its own copy of the response and retries within its own retry budget.
