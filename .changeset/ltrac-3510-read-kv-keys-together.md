---
"@bigcommerce/catalyst-core": patch
---

Speed up requests that miss the proxy's in-memory KV cache. A new `withKvPrefetch` proxy reads the locale config, the cookie consent setting, the route and the store status in one round, so the proxies after it no longer wait on their own reads one after another. A request on the default channel at a path without a locale prefix now waits on one round of KV reads instead of up to three, and any other request on at most two.
