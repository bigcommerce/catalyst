---
"@bigcommerce/catalyst": patch
---

`catalyst create` now sets each Catalyst package dependency (such as `@bigcommerce/catalyst-client`) to the version that shipped with the `--gh-ref` it scaffolds from, instead of the latest version on npm. Projects created from an older ref no longer get package versions newer than that release. A package missing from the ref still falls back to npm's latest version.
