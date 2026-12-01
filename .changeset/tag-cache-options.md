---
'@bigcommerce/catalyst': minor
---

Storefront Hosting projects can tune the tag cache in a committed `catalyst.config.json`. `catalyst build` reads the `tagCache` key, validates it, and logs the settings it used. Projects without the file keep today's defaults.

```json
{
  "tagCache": {
    "shards": 4,
    "softReplicas": 1,
    "hardReplicas": 1,
    "regionalCacheTtlSeconds": 30
  }
}
```

| Option | Default | Allowed |
| --- | --- | --- |
| `shards` | 4 | 1–8 |
| `softReplicas` | 1 | 1–2 |
| `hardReplicas` | 1 | 1–2 |
| `regionalCacheTtlSeconds` | 30 | 10–300 |

Each option can also be set for one build with a flag or env var, which overrides the file, for example `--tag-cache-shards 8` or `CATALYST_TAG_CACHE_SHARDS=8`. `catalyst build` and `catalyst deploy` both accept them, and the build log names any value that came from one.

A value outside its range, or an unknown option, fails the build with a message naming the option.
