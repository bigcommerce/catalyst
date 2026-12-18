---
"@bigcommerce/catalyst": patch
---

Fix the CLI telling users an Infrastructure API is "not enabled" when their access token was actually missing a scope. The API gateway answers a missing scope with a 403 and a disabled feature flag with an empty 404, so the CLI now reports each one separately across `catalyst create`, `deploy`, `projects`, `domains` and `logs`. A 403 names the scopes the endpoint needs and suggests `catalyst auth login`. An empty 404 says the API isn't enabled for the store. Other responses that had no message in the body now get specific guidance too: rate limits (429, with how long to wait), unavailable stores (423), conflicts (409), failed preconditions (412) and gateway errors (501, 502, 504). `catalyst logs tail` now retries when it is rate limited instead of exiting.
