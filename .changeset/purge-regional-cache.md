---
"@bigcommerce/catalyst": patch
---

Speed up cached page renders on Storefront Hosting. Tag lookups now stay cached for up to a day instead of 30 seconds and refresh in the background after 10 minutes, so a cache hit rarely waits on a Durable Object. `revalidateTag` and `revalidatePath` purge them in every data center. Rebuild and redeploy to pick it up.
