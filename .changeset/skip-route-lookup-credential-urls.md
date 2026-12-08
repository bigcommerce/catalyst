---
'@bigcommerce/catalyst-core': patch
---

Skip the route lookup and its KV cache for password reset links (`/change-password` and the legacy `/login?action=change_password` form) and Customer Login API links (`/login/token/*`), so the token in the URL is never used as a cache key.
