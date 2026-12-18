---
"@bigcommerce/catalyst-core": patch
---

Show a "We're experiencing high traffic" page when the store is rate limited, instead of a server error or, for a failed route lookup, a 404. Adds the `Error.Busy` translations.
