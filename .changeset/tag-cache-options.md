---
'@bigcommerce/catalyst': minor
---

Storefront Hosting projects can set the tag cache's regional cache TTL in a committed `catalyst.config.json`. `catalyst build` reads the `tagCache` key, validates it, and logs the setting it used. Projects without the file keep today's default of 30 seconds.

```json
{
  "tagCache": {
    "regionalCacheTtlSeconds": 120
  }
}
```

`regionalCacheTtlSeconds` takes a whole number from 10 to 300. A higher value means fewer tag cache reads reach the Durable Objects, but a revalidation takes up to that long to show up in other data centers.

The value can also be set for one build with `--tag-cache-regional-cache-ttl-seconds` or `CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS`, which override the file. `catalyst build` and `catalyst deploy` both accept them, and the build log names the override.

A value outside the range, or an unknown option, fails the build with a message naming it.
