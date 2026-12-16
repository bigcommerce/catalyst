---
"@bigcommerce/catalyst-core": patch
---

Share one retry budget across every GraphQL request in a render, so a rate-limited page spends at most 5 seconds waiting to retry.
