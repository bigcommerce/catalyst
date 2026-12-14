---
"@bigcommerce/catalyst": patch
---

Fix `catalyst build` failing on pnpm 10.13 and earlier with `ERR_PNPM_SPEC_NOT_SUPPORTED_BY_ANY_RESOLVER`. Those pnpm versions don't recognize `pnpm dlx --allow-build` and read it as a package name. The Wrangler dry-run now passes `--allow-build=esbuild` and `--allow-build=workerd` only when pnpm is 10.14 or later. pnpm 12 still needs them.
