---
"@bigcommerce/catalyst": patch
---

Bump `tar` to `8.1.9`. Versions before 8.0.0 have high-severity advisories, including symlink escapes during extraction. `catalyst create` uses `tar` to extract the Catalyst download.
