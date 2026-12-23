---
"@bigcommerce/catalyst-core": patch
---

Set `REUSE_BUILD_CONFIG=true` to load `next.config.ts` from an existing `build-config/build-config.json` instead of fetching store settings. Tools that load the config, such as `next typegen` before lint, can then run without store credentials.
