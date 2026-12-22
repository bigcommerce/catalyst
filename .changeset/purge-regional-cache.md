---
"@bigcommerce/catalyst": patch
---

Speed up cached page renders on Storefront Hosting. The tag cache's regional entries now refresh in the background, so a cache hit rarely waits on a Durable Object. They refresh every 30 seconds and stay up to an hour. When Storefront Hosting passes a purge stub, they refresh every 10 minutes and stay up to a day, and `revalidateTag` and `revalidatePath` purge them in every data center. Rebuild and redeploy to pick it up.
