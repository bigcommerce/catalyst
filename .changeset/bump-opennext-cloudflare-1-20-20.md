---
"@bigcommerce/catalyst": patch
---

Bump `@opennextjs/cloudflare` to `1.20.20` for new Storefront Hosting projects. Storefronts built on `1.20.18` returned a 500 with `Cannot read properties of undefined (reading 'parse')` for any request that had a `Cookie` header.

`catalyst build` and `catalyst deploy` offer to update an existing project that pins an older version. To update by hand, run `pnpm add @opennextjs/cloudflare@1.20.20` in the storefront and deploy again.
