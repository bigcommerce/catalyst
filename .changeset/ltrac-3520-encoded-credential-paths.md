---
"@bigcommerce/catalyst-core": patch
---

Keep reset and login-link tokens out of the route cache when the link's path is percent-encoded, once or more, like `/%63hange-password?c=…&t=…` or `/%2563hange-password?c=…&t=…`. The proxy now checks the fully decoded path before looking up the route, so these requests read only the store status from KV, as the plain links already did.
