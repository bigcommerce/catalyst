---
'@bigcommerce/catalyst': patch
---

Look up the OAuth client ID for browser login from the Catalyst CLI API (`/.well-known/catalyst-cli.json`) instead of relying only on the value bundled with the CLI, so installed versions keep working if the client ID is rotated. The bundled value is still used when the lookup is unavailable.
