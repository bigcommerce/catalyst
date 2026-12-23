---
"@bigcommerce/catalyst": patch
---

Speed up cached page renders on Storefront Hosting. The tag cache's regional entries now refresh in the background instead of expiring, so a cache hit rarely waits on a Durable Object. An entry refreshes once a hit finds it older than `regionalCacheTtlSeconds` (30 seconds by default) and stays up to an hour. Rebuild and redeploy to pick it up.
