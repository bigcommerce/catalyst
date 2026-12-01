---
'@bigcommerce/catalyst': minor
---

Add a `--code-only` flag to `catalyst create` (and `pnpm create @bigcommerce/catalyst`). It scaffolds the project without logging in or connecting a store or channel, so you can run it as a non-interactive one-liner, for example `catalyst create --project-name my-store --code-only`. Run `catalyst channels link` in the project later to connect a channel.
