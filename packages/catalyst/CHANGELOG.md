# @bigcommerce/catalyst

## 1.9.0

### Minor Changes

- [#3421](https://github.com/bigcommerce/catalyst/pull/3421) [`3d83aa2`](https://github.com/bigcommerce/catalyst/commit/3d83aa2f9369548295f33a7039c6dacb2fde60fc) Thanks [@jorgemoya](https://github.com/jorgemoya)! - **Breaking:** `catalyst create --hosting commerce` is no longer accepted. Use `--hosting bigcommerce` instead. The `commerce` value has been deprecated since `--hosting bigcommerce` was added, and now fails with "Allowed choices are self-hosted, bigcommerce."

### Patch Changes

- [#3408](https://github.com/bigcommerce/catalyst/pull/3408) [`5ff07c8`](https://github.com/bigcommerce/catalyst/commit/5ff07c85f6ffa1f7205ab0504b1f989cf4adcb48) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Bump `tar` to `8.1.9`. Versions before 8.0.0 have high-severity advisories, including symlink escapes during extraction. `catalyst create` uses `tar` to extract the Catalyst download.

- [#3416](https://github.com/bigcommerce/catalyst/pull/3416) [`3eaeaf2`](https://github.com/bigcommerce/catalyst/commit/3eaeaf2e58b5378597667b165c174f839bc15f92) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Bump `zod` to `^4.6.6`. Earlier versions can exhaust memory while validating oversized constrained collections.

- [#3401](https://github.com/bigcommerce/catalyst/pull/3401) [`58bb079`](https://github.com/bigcommerce/catalyst/commit/58bb079bc6f6d2879380662523450c93a47ee87e) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Fix the CLI telling users an Infrastructure API is "not enabled" when their access token was actually missing a scope. The API gateway answers a missing scope with a 403 and a disabled feature flag with an empty 404, so the CLI now reports each one separately across `catalyst create`, `deploy`, `projects`, `domains` and `logs`. A 403 names the scopes the endpoint needs and suggests `catalyst auth login`. An empty 404 says the API isn't enabled for the store. Other responses that had no message in the body now get specific guidance too: rate limits (429, with how long to wait), unavailable stores (423), conflicts (409), failed preconditions (412) and gateway errors (501, 502, 504).

- [#3420](https://github.com/bigcommerce/catalyst/pull/3420) [`ca6ac95`](https://github.com/bigcommerce/catalyst/commit/ca6ac959f0043cf4538236444240d22b4964cb96) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst create` now sets each Catalyst package dependency (such as `@bigcommerce/catalyst-client`) to the version that shipped with the `--gh-ref` it scaffolds from, instead of the latest version on npm. Projects created from an older ref no longer get package versions newer than that release. A package missing from the ref still falls back to npm's latest version.

- [#3411](https://github.com/bigcommerce/catalyst/pull/3411) [`b8f875a`](https://github.com/bigcommerce/catalyst/commit/b8f875aa05e881577b123c9c28bf104e3e395109) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Fix an infinite redirect when a shopper logs out of a storefront on Storefront Hosting. The proxy's re-issued session cookie was sent after the logout route's deletion, so the browser kept the session. Cookies and headers set by a route handler or Server Action now take precedence over the proxy's, as they do in Next.js. Rebuild and redeploy the storefront to pick up the fix.

- [#3414](https://github.com/bigcommerce/catalyst/pull/3414) [`7a9a23a`](https://github.com/bigcommerce/catalyst/commit/7a9a23a3b91c33b7ba10a45b753fb7e9df8af6ad) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst projects create` now offers to set up Storefront Hosting after it links the new project, like `catalyst projects link` does. Before, setting up hosting without deploying meant running `projects link` on a project that was already linked.

## 1.8.1

### Patch Changes

- [#3391](https://github.com/bigcommerce/catalyst/pull/3391) [`ca96d90`](https://github.com/bigcommerce/catalyst/commit/ca96d90ecfc3cab498d8861c3f1d01c6755ffd2a) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Bump `@opennextjs/cloudflare` to `1.20.20` for new Storefront Hosting projects. Storefronts built on `1.20.18` returned a 500 with `Cannot read properties of undefined (reading 'parse')` for any request that had a `Cookie` header.

  `catalyst build` and `catalyst deploy` offer to update an existing project that pins an older version. To update by hand, run `pnpm add @opennextjs/cloudflare@1.20.20` in the storefront and deploy again.

- [#3392](https://github.com/bigcommerce/catalyst/pull/3392) [`33cfba8`](https://github.com/bigcommerce/catalyst/commit/33cfba831ded265a7e50fb55be9021469bdc013d) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Fix `catalyst build` failing on pnpm 10.13 and earlier with `ERR_PNPM_SPEC_NOT_SUPPORTED_BY_ANY_RESOLVER`. Those pnpm versions don't recognize `pnpm dlx --allow-build` and read it as a package name. The Wrangler dry-run now passes `--allow-build=esbuild` and `--allow-build=workerd` only when pnpm is 10.14 or later. pnpm 12 still needs them.

## 1.8.0

### Minor Changes

- [#3366](https://github.com/bigcommerce/catalyst/pull/3366) [`55e4432`](https://github.com/bigcommerce/catalyst/commit/55e4432d3e727386eed3616f63fb1f91e1e4b50e) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Add a `--code-only` flag to `catalyst create` (and `pnpm create @bigcommerce/catalyst`). It scaffolds the project without logging in or connecting a store or channel, so you can run it as a non-interactive one-liner, for example `catalyst create --project-name my-store --code-only`. Run `catalyst channels link` in the project later to connect a channel.

- [#3365](https://github.com/bigcommerce/catalyst/pull/3365) [`20eec97`](https://github.com/bigcommerce/catalyst/commit/20eec975ddb936af5c6d236edb7b2e0a51a8e115) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Storefront Hosting projects can set the tag cache's regional cache TTL in a committed `catalyst.config.json`. `catalyst build` reads the `tagCache` key, validates it, and logs the setting it used. Projects without the file keep today's default of 30 seconds.

  ```json
  {
    "tagCache": {
      "regionalCacheTtlSeconds": 120
    }
  }
  ```

  `regionalCacheTtlSeconds` takes a whole number from 10 to 300. A higher value means fewer tag cache reads reach the Durable Objects, but a revalidation takes up to that long to show up in other data centers.

  The value can also be set for one build with `--tag-cache-regional-cache-ttl-seconds` or `CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS`, which override the file. `catalyst build` and `catalyst deploy` both accept them, and the build log names the override.

  A value outside the range, or an unknown option, fails the build with a message naming it.

### Patch Changes

- [#3362](https://github.com/bigcommerce/catalyst/pull/3362) [`9785c57`](https://github.com/bigcommerce/catalyst/commit/9785c578acd4c3b69f3efe74b8c1c6d70790e0ec) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Look up the OAuth client ID for browser login from the Catalyst CLI API (`/.well-known/catalyst-cli.json`) instead of relying only on the value bundled with the CLI, so installed versions keep working if the client ID is rotated. The bundled value is still used when the lookup is unavailable.

## 1.7.0

### Minor Changes

- [#3357](https://github.com/bigcommerce/catalyst/pull/3357) [`3a71752`](https://github.com/bigcommerce/catalyst/commit/3a7175257e44e19800699cd113a7ad42d6b59ba4) Thanks [@jordanarldt](https://github.com/jordanarldt)! - `catalyst domains add` and `catalyst domains status` print the DNS records that validate a custom domain when a third-party WAF or reverse proxy sits in front of it, so you can publish them without contacting Support.

### Patch Changes

- [#3353](https://github.com/bigcommerce/catalyst/pull/3353) [`f8750f3`](https://github.com/bigcommerce/catalyst/commit/f8750f3ead894e56e366f1c3b0aed3d60e3f4aea) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Install dependencies with the package manager on your PATH instead of corepack's cached default version, and on pnpm 11+ write the build allowlist to `pnpm-workspace.yaml` so installs don't fail with `ERR_PNPM_IGNORED_BUILDS`.

- [#3356](https://github.com/bigcommerce/catalyst/pull/3356) [`5ae3b82`](https://github.com/bigcommerce/catalyst/commit/5ae3b8215f8c8ed45dc1d2bac5f3600a36282408) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Speed up cached page renders on Storefront Hosting. Setup now pins `@opennextjs/cloudflare` 1.20.18, which reads each tag from the Durable Objects once per request instead of once per cached entry. Tag lookups also stay in the regional cache for 30 seconds instead of 5, and the tag cache uses fewer Durable Objects so they stay warm.

  Migration: 1.20.18 needs Next.js 16.4.5. Run `catalyst upgrade`, then deploy; the CLI offers to update the adapter pin.

## 1.6.1

### Patch Changes

- [#3334](https://github.com/bigcommerce/catalyst/pull/3334) [`62789dd`](https://github.com/bigcommerce/catalyst/commit/62789dd085576e828713fff2e812dc8da478b8b9) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Fix the `--store-hash`, `--access-token` and `--project-uuid` help text, which said the values were read from `.env`. They are read from `CATALYST_STORE_HASH`, `CATALYST_ACCESS_TOKEN` and `CATALYST_PROJECT_UUID` in the shell, or from `.bigcommerce/project.json`. The `--env-path` help now says that CLI options are not read from the env file.

## 1.6.0

### Minor Changes

- [#3325](https://github.com/bigcommerce/catalyst/pull/3325) [`ef210dd`](https://github.com/bigcommerce/catalyst/commit/ef210dde564a1c0ca3dc7822d6e07b34e57cbab1) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Storefront Hosting setup no longer renames `proxy.ts` to `middleware.ts`. `@opennextjs/cloudflare` 1.20.15 bundles `proxy.ts` directly, so setup now pins it (up from 1.20.6) and `catalyst build` defaults to Wrangler 4.156.0.

  Migration: projects set up by an older CLI keep their generated `middleware.ts` and continue to work. If `catalyst upgrade` brings `proxy.ts` back beside it, the CLI offers to delete `middleware.ts`; move any changes you made in it into `proxy.ts` first. `catalyst upgrade` now also stages the files it removes, `middleware.ts` and `instrumentation.ts`.

### Patch Changes

- [#3328](https://github.com/bigcommerce/catalyst/pull/3328) [`1eb332b`](https://github.com/bigcommerce/catalyst/commit/1eb332b856a3c9ac9a8965624f74850735447552) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst deploy` no longer crashes with `TypeError: terminated` when the deployment status stream disconnects. It reconnects until the deployment completes or fails, and no longer reports success when the stream closes before the deployment finishes.

- [#3324](https://github.com/bigcommerce/catalyst/pull/3324) [`5328817`](https://github.com/bigcommerce/catalyst/commit/53288177cf771d77b451104dde54c8f14142c851) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst build` and `catalyst deploy --env-path <file>` now use only that file. A `.env.local` or `.env` on disk is no longer read by the build or baked into the deployed worker as a runtime fallback.

  `catalyst deploy --env-path <file>` also sends the file's variables to the deployment, overriding values saved with `catalyst env add`. `--secret` still wins over both. Previously, saved values overrode the `--env-path` file at runtime.

- [#3329](https://github.com/bigcommerce/catalyst/pull/3329) [`16d0c07`](https://github.com/bigcommerce/catalyst/commit/16d0c07392836cc077ebbb6ef254756b78d3b93f) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Keep `instrumentation.ts` and `@vercel/otel` during Storefront Hosting setup when the hook already sends spans to Workers tracing, instead of prompting to remove them.

- [#3322](https://github.com/bigcommerce/catalyst/pull/3322) [`3e5e3d5`](https://github.com/bigcommerce/catalyst/commit/3e5e3d50924ca2e8255fb3ade60ed7268221dcf8) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst channels update` now keeps a channel's custom checkout URL when the new storefront URL shares its main domain, instead of letting it fall back to the default channel's domain.

## 1.5.0

### Minor Changes

- [#3275](https://github.com/bigcommerce/catalyst/pull/3275) [`7090b4c`](https://github.com/bigcommerce/catalyst/commit/7090b4cea20fa67d482e632bc2665ac188bbf902) Thanks [@parthshahp](https://github.com/parthshahp)! - Add ways to send feedback to the BigCommerce team from the CLI:
  - After a successful `catalyst deploy`, the CLI can ask one question: how was your experience using the Catalyst CLI with Storefront Hosting (0–10), with an optional comment. It asks at most once every three months on each machine. Press Enter without a number to skip it. It never asks in CI or without a TTY. To turn it off, pass `--no-hints` or set `CATALYST_NO_HINTS`. Only the score, your comment, the CLI version, and the command name are sent.
  - After an unexpected error, the CLI asks whether to send an error report to BigCommerce (default: No). The report has the error message and stack, the command, the Correlation ID, the CLI version, and the `catalyst debug` report, with the home directory shown as `~`. Errors that you can fix yourself (bad input, an expired token, a 4xx response) do not ask. In CI, without a TTY, or without credentials, the CLI shows a hint to run `catalyst feedback` instead. `--no-hints` and `CATALYST_NO_HINTS` turn off the question and the hint.
  - `catalyst feedback` sends feedback, a bug report, or a feature request at any time. Pass `--title` and `--description`, or answer the prompts. The `catalyst debug` report is attached (with no secret values, and the home directory shown as `~`). Use `--no-diagnostics` to send without it.

### Patch Changes

- [#3268](https://github.com/bigcommerce/catalyst/pull/3268) [`4b2daee`](https://github.com/bigcommerce/catalyst/commit/4b2daeeed3fd82699a98ebac0f00891907d2d8ae) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst channels update --checkout-url` now checks that the checkout URL is serving a certificate, and warns if it isn't, so the command doesn't finish silently before checkout loads. On a Storefront Hosting deployment hostname (`c.<project>`), where setting the URL is what provisions the certificate, it waits for the certificate to be issued first.

- [#3267](https://github.com/bigcommerce/catalyst/pull/3267) [`9d528fc`](https://github.com/bigcommerce/catalyst/commit/9d528fc7b06c63d56a1882829014c2fd57f4bd99) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Fix `catalyst upgrade` failing with ``unknown option `merge-base'`` on git versions older than 2.40.

- [#3279](https://github.com/bigcommerce/catalyst/pull/3279) [`3425ecc`](https://github.com/bigcommerce/catalyst/commit/3425ecc2757c2fb5ccd3c547ae3dc738512848e6) Thanks [@jorgemoya](https://github.com/jorgemoya)! - The CLI now refers to Storefront Hosting instead of Native Hosting and Commerce Hosting in help text, prompts and messages. `catalyst create --hosting bigcommerce` replaces `--hosting commerce`, which still works but prints a deprecation warning.

- [#3282](https://github.com/bigcommerce/catalyst/pull/3282) [`b682f25`](https://github.com/bigcommerce/catalyst/commit/b682f25c01e11cd9ccd55e3c5fdd0b6dfb6e3680) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst logs tail` no longer drops log events when it rotates its connection, and no longer prints the same event twice after reconnecting.

## 1.4.2

### Patch Changes

- [#3245](https://github.com/bigcommerce/catalyst/pull/3245) [`bd061a2`](https://github.com/bigcommerce/catalyst/commit/bd061a25360373e12d7fd18e724f26228d2bf8d2) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Fix `catalyst build` and `catalyst deploy` failing on pnpm 12 with `ERR_PNPM_IGNORED_BUILDS`. pnpm 12 stops `pnpm dlx` when a package has build scripts that haven't been approved, and Wrangler depends on `esbuild` and `workerd`, which both have one. The Wrangler dry-run now passes `--allow-build` for those two packages. Older pnpm versions accept the same flags.

- [#3240](https://github.com/bigcommerce/catalyst/pull/3240) [`55fb9bc`](https://github.com/bigcommerce/catalyst/commit/55fb9bcae3b918373e187bae14949cfde5be6aab) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Fix the cross-domain checkout warning for storefronts on an auto-generated hostname (`<project>.catalyst-sandbox.store`). It no longer says a checkout URL can't be set there. Instead it names the checkout hostname, `c.<project>.catalyst-sandbox.store`, and prints the `catalyst channels update --checkout-url` command that sets it. A custom domain is no longer mistaken for an auto-generated hostname.

- [#3248](https://github.com/bigcommerce/catalyst/pull/3248) [`740474d`](https://github.com/bigcommerce/catalyst/commit/740474d7ec279ac119be9adfab54ed0ab16c1d7c) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Put checkout on the same domain as a native-hosted storefront. For a storefront on an auto-generated hostname, the checkout URL is `https://c.<project>.<zone>`:
  - `catalyst deploy --update-site-url --update-checkout-url` sets it without prompting.
  - An interactive `catalyst deploy` without those flags offers to point the channel at the deployment and to move its checkout there. Both questions default to No, and declining is remembered per channel in `.bigcommerce/project.json`.
  - `catalyst channels update` offers it after changing a site URL.

  After setting it, the CLI waits for the certificate, which usually takes a minute or two. If none is issued within six minutes, the checkout URL is removed so checkout keeps working on the default domain. An existing custom checkout URL is left alone, and re-running with an unchanged site URL no longer resets the checkout URL. Nothing is asked without a terminal or in CI.

- [#3239](https://github.com/bigcommerce/catalyst/pull/3239) [`00c2f48`](https://github.com/bigcommerce/catalyst/commit/00c2f486582f1cf055edce1d432a7a46c7bfbaef) Thanks [@mfaris9](https://github.com/mfaris9)! - `catalyst deploy` now sends `CATALYST_HOSTING=native` as a plain-text deployment variable so the storefront can identify itself as native hosted.

## 1.4.1

### Patch Changes

- [#3226](https://github.com/bigcommerce/catalyst/pull/3226) [`039f322`](https://github.com/bigcommerce/catalyst/commit/039f3223287daaeb03800b1b8380dbbe49c4d877) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Let `catalyst auth login` re-authenticate when the stored token has expired, instead of demanding an explicit `catalyst auth logout` first.

  Every authenticated command answers a rejected token with "Your access token is invalid or has expired. Run `catalyst auth login` to re-authenticate." But `login` only checked whether credentials were _present_, not whether they still worked, so it replied "Already logged in to store X. Run `catalyst auth logout` first to re-authenticate." The two commands sent the user in a circle, and the only way out was to know to run `auth logout`.

  `login` now verifies the credentials it finds before refusing. If they still work it reports the store and exits as before; if the API rejects them it says so and carries straight on to re-authentication.

  A verification failure that isn't a rejection (API unreachable, 5xx) is treated as "couldn't tell" rather than "invalid": the credentials are kept and the command exits, since the device-code flow needs the same network that just failed and would only swap one error for another.

  `catalyst auth login --store-hash <hash> --access-token <token>` also now does what it is documented to do. It was listed under "Login with existing credentials (skips interactive flow)", but that path never wrote the credentials anywhere — it reported "Already logged in" and exited, so nothing was stored and the next command was still unauthenticated. Passing both flags now verifies them and saves them to `.bigcommerce/project.json`, replacing whatever was there. Only the flags count: these options also read `CATALYST_STORE_HASH`/`CATALYST_ACCESS_TOKEN`, and an exported env var is ambient config that must not turn a plain `catalyst auth login` into a silent credential write. Rejected credentials are reported as rejected rather than silently ignored in favour of a browser login; unverifiable ones are stored with a warning.

  Also adds `catalyst auth login --force` to skip the verification and re-authenticate (or store what was passed) outright.

- [#3225](https://github.com/bigcommerce/catalyst/pull/3225) [`118456f`](https://github.com/bigcommerce/catalyst/commit/118456fe627bf2c288725b5bc037d1c6e76b5d42) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Stop `catalyst upgrade` from reverting the CLI-managed npm scripts, which turned `catalyst start` back into `next start`.

  `catalyst create` points `build`, `start` and `deploy` at the CLI so they dispatch on project state (`catalyst start` falls through to `next start` for a project that isn't set up for Commerce Hosting, so the scripts are correct for self-hosted projects too). The upstream tree keeps its own `next`-based commands, so in every created project those lines are a permanent ours-vs-base difference — and `upgrade` had no handling for them, unlike the `@bigcommerce/catalyst` devDependency, which is safe only because it has no upstream counterpart.

  That difference is harmless until core edits a neighbouring line. Core 1.11.0 added `"test": "vitest run"` directly below `"start"`, which put a genuine upstream insertion right next to the one line the CLI had rewritten. Neither merge engine can reconcile the two, so `package.json` came out conflicted with `catalyst start` on one side and `next start` plus the new `test` script on the other. Resolving toward the incoming side — the obvious choice, since you do want the new script — silently dropped `catalyst start`. `build` was exposed the same way, and `deploy` was exposed to any upstream script appended at the end of the block.

  Both downloaded sides are now pinned to the commands the project already has for those three keys before the merge runs, so the merge sees no change there at all: the project's scripts survive untouched and additions around them still apply cleanly. Only keys the project has actually diverged from its base on are pinned — where it matches base there is no difference to conflict with, and leaving it alone lets a genuine upstream edit through. Whenever the two versions disagree about one of these scripts — core changed the command, introduced it, or dropped it — the upgrade reports it rather than hiding it behind the pin.

- [#3223](https://github.com/bigcommerce/catalyst/pull/3223) [`f6db31b`](https://github.com/bigcommerce/catalyst/commit/f6db31b3b20b3b53f1e2eeec9a83ed438b21d283) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst channels info` no longer asks you to "Select the channel to update." Its channel picker inherited that copy from `channels update`, which implied a write the command never makes — `info` only reports a channel's storefront, canonical and checkout URLs. It now asks "Select a channel."; the update flows keep their own wording.

- [#3208](https://github.com/bigcommerce/catalyst/pull/3208) [`6772c50`](https://github.com/bigcommerce/catalyst/commit/6772c507e1f11f6dc4cabfc71f50805c6e37bc0d) Thanks [@mfaris9](https://github.com/mfaris9)! - `catalyst upgrade` now removes native-hosting-incompatible `instrumentation.ts` that a merge reintroduces, instead of leaving it for the merchant to delete by hand.

## 1.4.0

### Minor Changes

- [#3203](https://github.com/bigcommerce/catalyst/pull/3203) [`b68192a`](https://github.com/bigcommerce/catalyst/commit/b68192aac81e2f96e7e6dbc28800773bb1ba2f80) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Upgrade `@opennextjs/cloudflare` from 1.17.3 to 1.20.6, and the Wrangler version the build runs from 4.90.0 to 4.128.0.

  A stray `@opennextjs/cloudflare` entry is also removed from the repo root, where it should never have been. The adapter stays a peer dependency of the CLI package, which is the correct declaration: the copy that matters has to live in the merchant's own project, both so the build can invoke the adapter's binary from there and because the generated `open-next.config.ts` imports it. Wrangler is not declared anywhere, since the build invokes a pinned version directly. Neither belongs in this repo's dependency graph.

  `catalyst build` and `catalyst deploy` now offer to update a project's own `@opennextjs/cloudflare` pin when it has fallen behind the version the CLI targets, and reinstall so the worker is compiled against it. The check runs on the shared build path, immediately before the adapter is invoked. That pin lives in the project's `package.json`, so it previously stayed at whatever version the project was scaffolded with and adapter fixes were skipped with no indication at all.

  The upgrade is offered only when it is safe to take. A project whose Next.js version the newer adapter does not support is told to run `catalyst upgrade` first, rather than being handed an unsupported dependency set. Nothing is changed under `catalyst deploy --prebuilt`, which skips the build and would upload a bundle the new adapter never compiled, nor in a non-interactive environment such as CI, where rewriting dependencies would break an install against a frozen lockfile — both report the exact command to run instead. A project already on, or ahead of, the target version is left alone silently.

  The adapter's version range on the CLI is relaxed to `^1.17.3` and marked optional, and a stray `@opennextjs/cloudflare` entry is removed from the repo root. It was previously an exact pin, which meant projects still on the older adapter version could not install the upgraded CLI at all — the projects the upgrade prompt above is meant to reach — and projects hosted somewhere that never installs the adapter reported it as missing.

  Node 20 is dropped from the supported `engines` range, which is now `^22.0.0 || ^24.0.0`. Every Wrangler release the adapter now accepts requires Node 22 or later. In practice `catalyst build` and `catalyst deploy` already could not work on Node 20, because the previously pinned `wrangler@4.90.0` also requires it; what does regress is `catalyst start`.

  For stores already deployed on Commerce Hosting, the sharded tag cache Durable Object adds two columns to its table the first time it is accessed after the next deploy, backing the stale-while-revalidate `revalidateTag` support added upstream. The migration is automatic and no configuration change is needed.

  Fixes picked up in the range include a security fix for encoded paths bypassing middleware matching or selecting partially-decoded cache entries, a fix for `/_next/static/*` returning 404 on past deployments when a metadata-only Worker version became the newest one, and R2 cache population over remote dev, which is not subject to the Cloudflare API rate limit of 1,200 requests per 5 minutes that failed builds for large catalogs.

- [#3205](https://github.com/bigcommerce/catalyst/pull/3205) [`02aa913`](https://github.com/bigcommerce/catalyst/commit/02aa9134e6b2c9804f7472508bb95c402e89b6e4) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Add channel checkout URL support to the CLI: `catalyst channels info` reports it, `catalyst channels update` gains `--checkout-url` and `--remove-checkout-url`, and `catalyst deploy` gains `--update-checkout-url`.

  Checkout is hosted by BigCommerce and the redirect target is resolved server-side from channel config, so a storefront moved onto a Native Hosting domain keeps sending shoppers to whatever checkout domain the channel had before — with nothing in the CLI to inspect or change it.

  `catalyst channels info` — or bare `catalyst channels`, which now defaults to it — prints the channel's storefront, canonical and checkout URLs, and calls out when the channel has no checkout URL of its own (in which case BigCommerce falls back to the _default_ channel's primary URL, which may be an unrelated domain).

  `catalyst channels update` gains `--checkout-url` alongside `--hostname`, so both of a channel's URLs can be set in one command; passing a checkout flag on its own changes only the checkout URL and leaves the storefront URL alone. `--remove-checkout-url` reverts to the shared checkout domain and then reports where checkout actually landed, since the domain it falls back to belongs to the default channel and can't be known beforehand.

  `catalyst deploy --update-checkout-url`, alongside the existing `--update-site-url`, lets a merchant setting up a custom domain configure both of a channel's URLs in one pass. It prompts for the checkout URL after a successful deploy, defaulting to the `checkout.` subdomain of the channel's storefront domain. Unlike the site URL this can't be derived from the deployment, since the checkout domain has to already point at BigCommerce with a certificate provisioned there. Passing both flags resolves the channel once rather than asking twice, and either flow failing leaves the deploy reported as successful, since the bundle is already live by that point.

  All three surfaces warn when a channel's checkout domain doesn't share a main domain with its storefront. Pointing a channel's site URL at a new domain silently leaves checkout on the old one, and a cross-domain checkout is where shopper sessions and carts stop carrying over in browsers that restrict cross-domain cookies. `catalyst channels update` and `catalyst deploy --update-site-url` check for this right after they move the site URL, and `catalyst channels info` reports it too. The advice adapts to the storefront domain: on a custom domain it suggests the `checkout.<domain>` subdomain to point at BigCommerce, and on an auto-generated deployment hostname it explains that the shared checkout domain is the only option there and that a custom domain is the prerequisite for changing it. Two situations warn, with different copy: a channel that has never had a checkout URL of its own is inheriting the default channel's primary URL, which is where every channel starts; a channel whose own checkout URL no longer matches its storefront has most likely been left behind by a storefront URL change. The consequence is the same either way, so both warn — only the remedy differs. The check is advisory and never fails the command that ran it. Hostnames are compared by registrable domain using the public suffix list, matching what BigCommerce itself enforces: `store-x.example.store` and `store-x.c.example.store` share a domain and are accepted, while `example.co.uk` and `other.co.uk` do not.

  When `catalyst channels info` finds a cross-domain checkout it offers to fix it on the spot rather than only reporting it. The channel is already selected and the site already fetched at that point, so it prompts right there — defaulting to the `checkout.` subdomain of the storefront domain — instead of making you re-run the work as `catalyst channels update --checkout-url`. The offer is withheld in the two cases where it wouldn't help: when the storefront sits on a BigCommerce-managed hosting zone, where no checkout URL can be issued a certificate and BigCommerce would reject every value, and in non-interactive runs, which print the `catalyst channels update` command to run instead so the command stays scriptable.

  BigCommerce requires the checkout URL to share a main domain with the channel's storefront URL, so sessions carry between the two. That rule is enforced by the API rather than pre-checked locally — determining the registrable domain correctly requires the public suffix list — so the server's own explanation is surfaced verbatim on rejection. Note this also means a custom checkout URL is only possible on a custom storefront domain, and that the checkout domain must be pointed at BigCommerce with a certificate provisioned there, not added with `catalyst domains add`.

### Patch Changes

- [#3159](https://github.com/bigcommerce/catalyst/pull/3159) [`49a3432`](https://github.com/bigcommerce/catalyst/commit/49a34324925d65dad4e6b3e17d4d0b1d4132c978) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Fix `catalyst build`/`catalyst deploy` failing on native Windows during the OpenNext step. The generated `open-next.config.ts` hardcoded `node_modules/.bin/next build` as its `buildCommand`, which OpenNext runs through `execSync` (cmd.exe on Windows) — where the extensionless POSIX shim and forward-slash path fail to resolve. It now invokes `node ./node_modules/next/dist/bin/next build`, which works identically across sh and cmd.exe while still skipping the project's `generate` step.

- [#3169](https://github.com/bigcommerce/catalyst/pull/3169) [`ed8fc56`](https://github.com/bigcommerce/catalyst/commit/ed8fc56f2f438775e3ce3a9fda1b01f14f586f97) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Bind a `CATALYST_ROUTES_KV` Cloudflare KV namespace in the generated Wrangler config, so the routing cache used by `proxies/with-routes` has a shared store on BigCommerce Native Hosting instead of degrading to a per-invocation in-memory cache. The generated config points at a local-only placeholder namespace id used by `wrangler dev`/`catalyst start` and the `wrangler deploy --dry-run` bundling step; the real per-project namespace is bound at deploy time.

- [#3213](https://github.com/bigcommerce/catalyst/pull/3213) [`cdee279`](https://github.com/bigcommerce/catalyst/commit/cdee279c12705ac0b2cde5377332a390c2ff1345) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Stop writing `CATALYST_ACCESS_TOKEN` into `.env.local` during `catalyst create`. The CLI never read it back — env files are not consulted when resolving credentials — so its only effect was to imply that they are, leading users to add `CATALYST_STORE_HASH` alongside it and then hit "Missing credentials" from `catalyst project list` and `catalyst deploy`. `.env.local` now carries `BIGCOMMERCE_*` build variables only, and CLI configuration lives in `.bigcommerce/project.json`, which scaffolding already writes. Existing projects are unaffected: the stale entry is harmless and is left in place.

- [#3204](https://github.com/bigcommerce/catalyst/pull/3204) [`bb35f22`](https://github.com/bigcommerce/catalyst/commit/bb35f22d180f1d21e35caf12e50fd4aa0deec1e0) Thanks [@mfaris9](https://github.com/mfaris9)! - `catalyst build` and `catalyst deploy` now run GraphQL codegen (`generate`) automatically, so a fresh project no longer needs a manual `pnpm build` before its first deploy.

## 1.3.0

### Minor Changes

- [#3156](https://github.com/bigcommerce/catalyst/pull/3156) [`9990a87`](https://github.com/bigcommerce/catalyst/commit/9990a872931d95b38fc8c66cd216ccb0be041bf3) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Print the DNS records to publish when `catalyst domains add` succeeds. The A and CNAME values that point the domain at the project are shown with the success message, along with which to publish and a note that they are only returned when the domain is added. The records survive `--wait`, and are omitted when the API has none to share yet.

- [#3166](https://github.com/bigcommerce/catalyst/pull/3166) [`382bdf5`](https://github.com/bigcommerce/catalyst/commit/382bdf594bcc07425f6f82729659bfe9eaf9696c) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Standardize resource commands on plural names: `catalyst project` is now `catalyst projects`, and `catalyst channel` is now `catalyst channels`, matching the already-plural `domains` and `logs`. The singular form of every resource command remains as an alias — `project`, `channel`, `domain`, and `log` all still resolve — so existing scripts keep working. Telemetry continues to report the canonical plural name regardless of which form was typed.

- [#3192](https://github.com/bigcommerce/catalyst/pull/3192) [`d263871`](https://github.com/bigcommerce/catalyst/commit/d263871a7aab465be3bffad05c77c5649ac9afaf) Thanks [@chanceaclark](https://github.com/chanceaclark)! - `catalyst upgrade` now keeps your `@bigcommerce/catalyst*` dependencies up to date.

  Until now these versions never moved during an upgrade, so a project stayed pinned to whatever it was created with. The upgrade now brings them to the versions that shipped with the release you're upgrading to, handled like any other change: applied automatically, or flagged as a conflict if you'd pinned one on purpose.

  If your project still references these packages with `workspace:^`, the upgrade offers to swap them for published versions so your package manager can keep them current from then on. Declining, running without a terminal, or using `--dry-run` changes nothing; `--yes` accepts.

  Two new reminders round it out: run an install when the upgrade touched your `package.json`, and update `@bigcommerce/catalyst` itself when a newer version is out.

### Patch Changes

- [#3164](https://github.com/bigcommerce/catalyst/pull/3164) [`eef0c18`](https://github.com/bigcommerce/catalyst/commit/eef0c186544315c68f201ce9bdeccd563f4619aa) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Stop asking users to log in again after `catalyst create`. Credentials from the initial authentication are now written to the new project's `.bigcommerce/project.json` on every scaffold, not just `--hosting commerce`, so `catalyst deploy` no longer fails with "Missing credentials" and `catalyst project create` no longer re-prompts for login.

- [#3167](https://github.com/bigcommerce/catalyst/pull/3167) [`2ec54df`](https://github.com/bigcommerce/catalyst/commit/2ec54df10b80ee3768fdfa2c611d707ff1e69fc6) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Print every request under `catalyst logs tail --format request`, including requests that emitted no log messages. Previously each line was tied to a log entry, so a request that logged nothing disappeared from the stream. The `request` format now reads `[timestamp] METHOD URL (status) [LEVEL] message`, moving the level after the request details in both `logs tail` and `logs query`. `catalyst logs tail --help` now documents each format and notes that `default` and `short` only show requests with a message body.

- [#3193](https://github.com/bigcommerce/catalyst/pull/3193) [`391f96c`](https://github.com/bigcommerce/catalyst/commit/391f96c159ea482c1e09a519148ec1463d56ea39) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Replace the Durable Object revalidation queue with a self-fetch queue, so ISR revalidation can work on native hosting at all.

  **This does not make anything faster, and changes no behavior today.** Catalyst currently ships no route with a revalidate window, so the queue is never invoked. From the built prerender manifest, every prerendered route is `initialRevalidateSeconds: false` and `dynamicRoutes` is empty. The `next: { revalidate }` options on the product and faceted-search queries are fetch-level data caching and do not feed this queue.

  What this fixes is a trap rather than a slowdown: with the previous config, the first route to adopt ISR would have failed to revalidate _silently_, because the error thrown below is an `IgnorableError` (`logLevel = 0`, dropped by OpenNext's logger under the default threshold). Pages would have gone permanently stale with nothing in the logs.

  OpenNext's `doQueue` routes revalidation through a Durable Object whose constructor reads `env.WORKER_SELF_REFERENCE` and throws without it:

  ```js
  this.service = env.WORKER_SELF_REFERENCE;
  if (!this.service) throw new IgnorableError('No service binding for cache revalidation worker');
  ```

  **That binding cannot exist on native hosting.** A Cloudflare `service` binding resolves against account-level Workers, and a Catalyst deployment is a script inside a dispatch namespace, which is not addressable that way. Adding it was attempted and rejected at upload:

  ```
  400 Bad Request  code 10143
  Service binding 'WORKER_SELF_REFERENCE' references Worker
  '…' which was not found.
  ```

  The `dispatch_namespace` binding sometimes suggested as the alternative is worse: OpenNext calls `.fetch()` directly on the value while that binding exposes `.get(name)`, and `.get()` accepts _any_ script in the namespace — binding it into a tenant Worker would let any deployment invoke any other deployment's Worker.

  ## What changed

  Revalidation does not require a binding. It is a `HEAD` request to the page's own public URL carrying the build-time preview secret — exactly what the Durable Object issues once it holds the service handle. `queue` now uses a small self-contained queue that issues that request with a plain `fetch`, which leaves and re-enters through the dispatch router and arrives at the same Worker. `global_fetch_strictly_public` is already set, so the subrequest is not short-circuited internally.

  It remains wrapped in `queueCache`, so concurrent stale hits for one path still collapse into a single revalidation.

  **Trade-off:** the Durable Object's retry and max-concurrency handling is lost. A failed revalidation is retried on the next stale hit rather than by the queue itself, and revalidations are no longer capped at a concurrency limit.

  The `NEXT_CACHE_DO_QUEUE` binding is intentionally left in place. OpenNext's worker template exports all three Durable Object classes unconditionally, so it still resolves and needs no Durable Object migration; it is simply inert.

- [#3183](https://github.com/bigcommerce/catalyst/pull/3183) [`ce7d1b2`](https://github.com/bigcommerce/catalyst/commit/ce7d1b23ca2b352e9aad2d3f4b112513574156c2) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Restore tag checking on regional cache hits, replacing a CDN cache purge that never worked.

  `cachePurge` was declared in the generated `open-next.config.ts` but never had credentials on native hosting, so every purge attempt no-opped with `No cache zone ID or API token provided. Skipping cache purge.` The declaration alone was harmful: OpenNext's `isPurgeCacheEnabled()` only checks whether `cachePurge` is _declared_, not whether it works. Believing purge was handling invalidation, it disabled `shouldLazilyUpdateOnCacheHit` — documented as on by default for `'long-lived'` mode — and Catalyst additionally set `bypassTagCacheOnCacheHit: true`.

  A regional (Cache API) hit was therefore neither purged, nor refreshed from R2, nor checked against the tag cache. Stale data was served for the full `max-age` window (the route's `revalidate`, or a 30-minute default), and `revalidateTag` calls landing in that window had no effect on it.

  ## Purge and tag-checking are alternatives, and we had neither

  `doShardedTagCache.writeTags()` always writes the revalidation time to its Durable Object shards and always clears the regional _tag_ cache. Only the CDN purge is gated behind `isPurgeCacheEnabled()`. So tag invalidation was already durable — purge exists solely to evict _incremental cache_ entries held in the Cache API, which is exactly the check `bypassTagCacheOnCacheHit` was skipping.

  Either mechanism delivers correct invalidation: purge evicts the entries, or the tag cache is consulted on hits. Catalyst was configured for the first and got neither.

  ## What changed
  - Removed `bypassTagCacheOnCacheHit: true`, so the tag cache is consulted on a regional hit. The OpenNext docs require this option be paired with working purge: "make sure that the cache gets purged either by enabling the auto cache purging feature or manually."
  - Removed `cachePurge: purgeCache({ type: 'durableObject' })`, restoring `shouldLazilyUpdateOnCacheHit` to its documented default so a hit also refreshes from R2 in the background.

  The trade is an extra tag-cache read and R2 read on a cache hit, which is what those options were exchanging for correctness. Invalidation via `revalidateTag` now actually takes effect on regional cache hits.

  ## Why purge was not simply fixed

  Purge requires a Cloudflare API token bound into the Worker, and a Worker binding is readable by the merchant's own application code. Cloudflare purge is zone-scoped and native hosting places all tenants on one shared zone, so a token extracted from any tenant could purge every other tenant's cache. Scoping it to Cache Purge alone reduces the severity but does not remove it.

  Instant invalidation via purge remains worth having — it is faster than tag-checking and avoids the extra reads. Restoring it needs a design that keeps the credential out of tenant Workers, such as routing purge through a platform-owned worker or an authenticated service endpoint with per-tenant authorization.

  The `NEXT_CACHE_DO_PURGE` Durable Object binding is intentionally left in place. OpenNext's worker template exports all three DO classes unconditionally, so the binding still resolves and no Durable Object migration is required; it is simply inert until purge returns.

- [#3184](https://github.com/bigcommerce/catalyst/pull/3184) [`5f7e630`](https://github.com/bigcommerce/catalyst/commit/5f7e6306761ab459224638bfd6fd7ede568b0079) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Ship the `_headers` file so hashed static assets get an immutable `Cache-Control`, instead of being revalidated on every repeat page view.

  `packages/catalyst/templates/public_headers` has always specified the right policy for `/_next/static/*`, but nothing ever copied it into the build output — `build.ts` wrote only `open-next.config.ts` and `wrangler.jsonc`, and no `_headers` file existed anywhere in the repo.

  Without it, Workers Assets serves those files with its own default. Measured on a deployed store, all 32 hashed assets on a product page returned:

  ```
  cache-control: public, max-age=0, must-revalidate
  ```

  `max-age=0, must-revalidate` on a **content-hashed** filename is wrong by construction: the hash _is_ the version, so a given URL can never return different bytes. The header forced browsers to issue a conditional request for all 32 assets on every repeat view (~75ms each, all answered `304 Not Modified`), including 4 render-blocking CSS files and 3 fonts. With the intended `public,max-age=31536000,immutable`, those requests disappear entirely.

  The reason the header was missing at all is that `/_next/static/*` never reaches the Next.js server on Workers — Cloudflare's asset layer serves it directly, so Next's own immutable header never applies. `_headers` is the supported override, and OpenNext's `migrate` command generates a byte-identical `public/_headers` for exactly this reason, treating it as the app's responsibility.

  ## What changed
  - `build.ts` now copies `templates/public_headers` to `.open-next/assets/_headers`. It is written _after_ the OpenNext build, because that build regenerates the assets directory, and _before_ the Wrangler dry-run so Wrangler validates it. The existing recursive copy into `.bigcommerce/dist/assets` carries it into the uploaded bundle.
  - Added a regression test asserting the copy happens. The original bug was not a wrong value but an absent one, with nothing asserting it — verified the new test fails when the copy is removed.

- [#3178](https://github.com/bigcommerce/catalyst/pull/3178) [`a78f93c`](https://github.com/bigcommerce/catalyst/commit/a78f93cf72999de13fadd98cb144f1e1c5bc5bb1) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Stop `catalyst deploy` from wiping stored deployment environment variables. Commerce Hosting setup rebuilt `.bigcommerce/project.json` from scratch, dropping anything it didn't write itself — the `env` block managed by `catalyst env`, the persisted `apiHost`, and stored credentials when setup ran without them. Because `deploy` re-runs setup whenever the project isn't fully transformed, a routine deploy could silently discard variables that are sent as secrets on every deploy, leaving the next one to ship without them. Setup now merges into the existing file.

## 1.2.0

### Minor Changes

- [#3124](https://github.com/bigcommerce/catalyst/pull/3124) [`bb04eca`](https://github.com/bigcommerce/catalyst/commit/bb04ecab9e0e905efd04da10536083479f9e8ed3) Thanks [@parthshahp](https://github.com/parthshahp)! - Add pagination to `catalyst logs query`. Use `--limit <count>` (1–500) to cap the page size, `--after <cursor>` to page toward older entries, and `--before <cursor>` to page toward newer ones. When more entries are available, the CLI prints a ready-to-run command for the next page with the time window pinned to absolute timestamps.

## 1.1.1

### Patch Changes

- [#3119](https://github.com/bigcommerce/catalyst/pull/3119) [`bd72110`](https://github.com/bigcommerce/catalyst/commit/bd721106dbded48e823acad6548019d1210258f6) Thanks [@jordanarldt](https://github.com/jordanarldt)! - Add `store_v2_products`, `store_v2_content`, and `store_sites` OAuth scopes so `catalyst create` no longer errors when creating a new channel with sample data.

## 1.1.0

### Minor Changes

- [#3111](https://github.com/bigcommerce/catalyst/pull/3111) [`9565d76`](https://github.com/bigcommerce/catalyst/commit/9565d7636de95327651af0a90ced37a352241be7) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst` now reads the API host from `CATALYST_API_HOST` (renamed from `BIGCOMMERCE_API_HOST`) and resolves it with the same precedence as other credentials: `--api-host` flag > `CATALYST_API_HOST` > `.bigcommerce/project.json` `apiHost` > default `api.bigcommerce.com`. **Breaking:** the `BIGCOMMERCE_API_HOST` environment variable is no longer read — set `CATALYST_API_HOST` instead.

- [#3110](https://github.com/bigcommerce/catalyst/pull/3110) [`5ca4c61`](https://github.com/bigcommerce/catalyst/commit/5ca4c615ead79bc3bf1b7b1bc3ce1743fddeb12b) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Add the `catalyst debug` command, which prints a diagnostic report (CLI version, runtime, the project's package manager, project/config state, telemetry correlation ID, and which key files exist) to include when filing a bug report. Credentials and environment variables are resolved across the same chain a build uses (`process.env` > `.env.local` > `.env` > `.bigcommerce/project.json`) and reported by name and source only — secret values are never printed. Use `--json` for machine-readable output.

- [#3084](https://github.com/bigcommerce/catalyst/pull/3084) [`aadaf27`](https://github.com/bigcommerce/catalyst/commit/aadaf27b72cbbf0889262a26ca44daec54bdbbb4) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Add the `catalyst domains claim` command, which claims ownership of a custom domain that is already in use on another store. When you try to add a domain bound to a different store, `catalyst domains add` now prints the ownership-verification TXT record to publish; after publishing it, run `catalyst domains claim <domain>` to release the domain from the other store and bind it to your project.

- [#3089](https://github.com/bigcommerce/catalyst/pull/3089) [`8d9f9a9`](https://github.com/bigcommerce/catalyst/commit/8d9f9a92da07d65ec8c9cc9a45ec1ffb582d96c7) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Add the `catalyst domains transfer` command, which moves a custom domain from one project to another project in the same store (the same-store counterpart to `domains claim`). Pass `--to-project-uuid <uuid>` to target a specific project, or omit it to pick the destination interactively from your store's projects. When `catalyst domains add` fails because the domain is already bound to another project in the store, it now points you at the exact `domains transfer` command to move it instead of surfacing the raw API error.

- [#3098](https://github.com/bigcommerce/catalyst/pull/3098) [`05f600a`](https://github.com/bigcommerce/catalyst/commit/05f600a5fcee8c17927b2b56343f942a2e6d4b2c) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Env-file loading is now scoped to `catalyst build` and `catalyst deploy` — the only commands that need storefront environment variables (for the build). Previously `.env.local` was auto-loaded globally from the current working directory (but `.env` was not), which was surprising, inconsistent, and affected commands that don't use those variables. Now `build` and `deploy` auto-load `.env.local` and `.env` from the current directory (with `.env.local` taking precedence, and neither overriding your real environment), and you can point at a specific file with `--env-path <path>`. No other command reads env files.

  Migration: if you relied on env vars being auto-loaded for a command other than `build`/`deploy`, set them in your shell environment or pass the relevant flags instead. For a build with an env file outside the project directory, use `catalyst deploy --env-path ../.env.local`.

### Patch Changes

- [#3105](https://github.com/bigcommerce/catalyst/pull/3105) [`552cfb5`](https://github.com/bigcommerce/catalyst/commit/552cfb5c59a1e69b92f7018c2ddc3c9b3c5f0c61) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Add a `--wrangler-version <version>` flag to `catalyst build` and `catalyst deploy` so developers can build against a Wrangler version or dist-tag other than the pinned default. When omitted, the build uses the pinned default as before (and the flag is ignored by `deploy --prebuilt`, which skips the build). The value is validated to look like a version or dist-tag before it's interpolated into the `wrangler@<version>` spec.

- [#3102](https://github.com/bigcommerce/catalyst/pull/3102) [`fea7b30`](https://github.com/bigcommerce/catalyst/commit/fea7b30bab0d1b09dc5bddbe3884317968264760) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Add the `@bigcommerce/catalyst` CLI to a newly created project's `devDependencies` instead of `dependencies`. The CLI is a build-time tool (it only backs the `build`/`start`/`deploy` npm scripts) and is never imported at runtime, so it doesn't belong in runtime dependencies.

- [#3095](https://github.com/bigcommerce/catalyst/pull/3095) [`27373e8`](https://github.com/bigcommerce/catalyst/commit/27373e8a50c9bd0703f474364a7c269947d56179) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Validate channel names before creating a channel. `catalyst create` and `catalyst channel create` now reject names containing unsupported characters (such as an apostrophe in "Bob's Store") with a clear message that names the offending input and lists the allowed characters — letters, numbers, spaces, hyphens, and underscores — instead of surfacing an opaque API error. The interactive prompt validates as you type, and an invalid `--name` flag fails fast.

- [#3099](https://github.com/bigcommerce/catalyst/pull/3099) [`b4e5952`](https://github.com/bigcommerce/catalyst/commit/b4e595210b2a38e24aac98c656581dfbd67a1c8f) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Unify the device-code login UX across `auth login`, `create`, and the channel commands. The CLI now waits for you to press Enter before opening the browser and best-effort copies the one-time code to your clipboard so you can paste it directly (the code is still printed as a fallback). Non-interactive/CI runs skip the prompt and open directly.

- [#3097](https://github.com/bigcommerce/catalyst/pull/3097) [`e3e5ab2`](https://github.com/bigcommerce/catalyst/commit/e3e5ab2e3cae414e6067017b1a8939f472fa1456) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Fail `catalyst build`/`catalyst deploy` fast with a clear, actionable error when required environment variables (`BIGCOMMERCE_STORE_HASH`, `BIGCOMMERCE_STOREFRONT_TOKEN`, `BIGCOMMERCE_CHANNEL_ID`, `AUTH_SECRET`) aren't loaded, instead of surfacing a raw OpenNext/Next.js build stack trace. The check also runs on the plain `next build` fallthrough (non-Commerce-Hosting projects), not just the Commerce Hosting pipeline. The message names the missing variables and explains that the build auto-loads `.env.local` and `.env` from the current directory (or pass `--env-path <path>` to load a file from elsewhere).

- [#3107](https://github.com/bigcommerce/catalyst/pull/3107) [`0d42b12`](https://github.com/bigcommerce/catalyst/commit/0d42b12a59157eceba1397411de504767d7a309d) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Fix the dependency install step hanging indefinitely during `catalyst project link` and the `catalyst deploy` first-run setup. nypm runs the install through tinyexec, which in silent mode drains the child's stdout to completion before it reads stderr; pnpm floods stderr with Node warnings (on Node 26, thousands of `File descriptor N opened in unmanaged mode` lines), filling the stderr pipe buffer while tinyexec is still on stdout, so pnpm blocks writing and the install deadlocks. The install now runs the child with `NODE_NO_WARNINGS` (and pins `COREPACK_ENABLE_DOWNLOAD_PROMPT` off) so stderr never fills. The `link`/`deploy` setup paths also now detect the project's actual package manager from its lockfile instead of always forcing pnpm.

- [#3096](https://github.com/bigcommerce/catalyst/pull/3096) [`c1d0f3d`](https://github.com/bigcommerce/catalyst/commit/c1d0f3df789f304f8ce1aa07225cdcc5a110dfa3) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `project create` now shows the actionable "Infrastructure Projects API not enabled — contact support to join the beta" guidance when the API responds `404`, matching the existing `403` handling, instead of a cryptic `Failed to create project: Not Found`.

- [#3094](https://github.com/bigcommerce/catalyst/pull/3094) [`bf58b13`](https://github.com/bigcommerce/catalyst/commit/bf58b134cd870e04ec585eec465e93ce9481d13b) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Give the CLI readable, actionable errors when a BigCommerce API returns a 4xx or 5xx. A shared HTTP-error helper now turns a failed response into a clear message: it prefers the API's own reason (`detail`/`title`/field errors) and, when the body is empty or unparseable, falls back to curated copy for the status class. Client (4xx) errors are treated as user-actionable and print without the "share this Correlation ID with BigCommerce support" framing, while server (5xx) errors keep it. This replaces the raw `... failed: <status> <statusText>` throws across the `channel`, `project`, `deploy`, `logs`, and `auth` API paths.

- [#3088](https://github.com/bigcommerce/catalyst/pull/3088) [`ce03afb`](https://github.com/bigcommerce/catalyst/commit/ce03afb8e7ef27e4821e99f8fd4e4d94a7654922) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Stop framing clear, user-actionable CLI errors as bugs to report. Validation errors, not-found and not-enabled responses, conflicts, and bad command input now print just the message and exit, instead of appending a Correlation ID and a "share this with BigCommerce support" prompt. That framing is now reserved for genuine server-side (5xx) failures and unexpected errors. Applies across the `domains`, `project`, `channel`, `logs`, and `auth` commands via a shared `UserActionableError` type.

- [#3100](https://github.com/bigcommerce/catalyst/pull/3100) [`07cd41c`](https://github.com/bigcommerce/catalyst/commit/07cd41cd5867fd3fc520a7a3fda752f059bf0c5a) Thanks [@jorgemoya](https://github.com/jorgemoya)! - The CLI now follows `.env.example` as the source of truth when writing `.env.local`. Generated env files preserve the documented ordering and per-key comment blocks, render documented-but-unsupplied keys as blank/default active keys, and append any CLI-only variables in a clearly separated trailing section. Existing `.env.local` values are reconciled rather than clobbered on re-runs (e.g. `channel link`), so user-set values are preserved while newly documented keys are added in their canonical position.

## 1.0.0

### Major Changes

- [#3077](https://github.com/bigcommerce/catalyst/pull/3077) [`a45ab43`](https://github.com/bigcommerce/catalyst/commit/a45ab4346c27e8cc60d6ce64fb597f22dbde2243) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Introducing the Catalyst CLI (`@bigcommerce/catalyst`) — a single command-line tool for scaffolding, building, and deploying your Catalyst storefront to BigCommerce's Native Hosting infrastructure.

  ### Highlights
  - **Scaffold a storefront** — `catalyst create` downloads a clean, standalone project (flattened from `core/`, `workspace:` dependencies resolved to published versions, fresh git repo) via tarball extraction and connects it to your BigCommerce store. The package manager is auto-detected from `npm_config_user_agent`.
  - **Browser-based authentication** — Run `catalyst auth login` to authenticate via an OAuth device code flow. Credentials are stored locally in `.bigcommerce/project.json` for use by all subsequent commands. CI/CD environments can use `--store-hash` and `--access-token` flags or environment variables instead.
  - **Project & channel management** — Create, link, and list BigCommerce infrastructure projects with `catalyst project`, and connect storefront channels with `catalyst channel`.
  - **Build & deploy** — `catalyst build` runs the OpenNext Cloudflare build pipeline (deriving the Wrangler `compatibility_date` dynamically) and generates deployment artifacts. `catalyst deploy` bundles, uploads, and deploys your storefront with real-time progress streaming. Pass runtime secrets with `--secret KEY=VALUE`; environment variables are auto-detected as deploy secrets.
  - **Persisted deployment env vars** — Manage deployment environment variables across deploys with `catalyst env` (list and remove; values are masked).
  - **Custom domains** — Add, list, check the status of, and remove custom domains for a Native Hosting project with `catalyst domains`.
  - **Local preview** — `catalyst start` launches a local Cloudflare Workers preview of your built storefront via the OpenNext adapter.
  - **Live & historical logs** — `catalyst logs tail` streams real-time application logs with color-coded levels and auto-reconnect; `catalyst logs query` retrieves historical logs.
  - **In-place upgrades** — `catalyst upgrade` upgrades a project to a newer version via a resilient 3-way merge (`git merge-tree`, falling back to per-file `git merge-file`), producing resolvable conflict markers instead of ever aborting.
  - **Smart credential resolution** — Configuration is resolved in priority order: CLI flags → `--env-file` → process environment variables → `.bigcommerce/project.json`.
  - **Telemetry** — Anonymous usage telemetry with session and correlation IDs for support. Opt out anytime with `catalyst telemetry disable`.

  ### Commands

  | Command              | Description                                                          |
  | -------------------- | -------------------------------------------------------------------- |
  | `catalyst create`    | Scaffold and connect a Catalyst storefront to your BigCommerce store |
  | `catalyst auth`      | Authenticate, sign out, and verify stored credentials                |
  | `catalyst project`   | Create, link, and list infrastructure projects                       |
  | `catalyst channel`   | Connect a storefront channel to your project                         |
  | `catalyst build`     | Build your Catalyst project for deployment                           |
  | `catalyst deploy`    | Build and deploy to BigCommerce Native Hosting                       |
  | `catalyst env`       | Manage persisted deployment environment variables                    |
  | `catalyst domains`   | Manage custom domains for a Native Hosting project                   |
  | `catalyst start`     | Start a local Cloudflare Workers preview                             |
  | `catalyst logs`      | Stream live logs and query historical logs                           |
  | `catalyst upgrade`   | Upgrade a project to a newer version via 3-way merge                 |
  | `catalyst version`   | Display CLI, Node.js, and platform info                              |
  | `catalyst telemetry` | View or change telemetry collection status                           |

  ### Getting started

  ```bash
  cd core
  pnpm add @bigcommerce/catalyst@latest @opennextjs/cloudflare@1.17.3
  pnpm catalyst auth login
  pnpm catalyst project create
  pnpm catalyst deploy --secret BIGCOMMERCE_STORE_HASH=<hash> --secret BIGCOMMERCE_STOREFRONT_TOKEN=<token>
  ```

  For full documentation, see the [Native Hosting Overview](https://developer.bigcommerce.com/docs/storefront/catalyst/deployment/native-hosting/overview) and [CLI Reference](https://developer.bigcommerce.com/docs/storefront/catalyst/reference/cli).

## 1.0.0-alpha.6

### Patch Changes

- [#3061](https://github.com/bigcommerce/catalyst/pull/3061) [`eea1355`](https://github.com/bigcommerce/catalyst/commit/eea135543423dc0d50d6bff68d93f1548e54e096) Thanks [@jorgemoya](https://github.com/jorgemoya)! - `catalyst build` now derives the Cloudflare Workers `compatibility_date` dynamically (current date minus one month) instead of using a pinned date, keeping the build-time runtime semantics aligned with what the deployment service applies at deploy time.

## 1.0.0-alpha.5

### Minor Changes

- [#2988](https://github.com/bigcommerce/catalyst/pull/2988) [`24f35a4`](https://github.com/bigcommerce/catalyst/commit/24f35a4cc60d73036c264a896e816b98aa47bfba) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Show every deployed URL for each project in `catalyst project list` output (the canonical hostname plus any vanity hostnames) so users can recover the hosted storefront URLs without having to redeploy.

### Patch Changes

- [#3028](https://github.com/bigcommerce/catalyst/pull/3028) [`bdc6e0b`](https://github.com/bigcommerce/catalyst/commit/bdc6e0bf055262e1440bcc1ebcc55597256b424a) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Remove `core/instrumentation.ts` and the `@vercel/otel` dependency during Commerce Hosting setup. The hook isn't compatible with the OpenNext + Cloudflare Workers bundling path and caused a "Failed to prepare server" error on every cold start in `catalyst logs tail`. Self-hosted (non-Commerce Hosting) deployments are unaffected.

## 1.0.0-alpha.4

### Patch Changes

- [`de04f42`](https://github.com/bigcommerce/catalyst/commit/de04f42696b30b675bec2625eefa1e825b4a97ba) Thanks [@chanceaclark](https://github.com/chanceaclark)! - Add built-in help text to all CLI commands so `catalyst <command> --help` is the canonical reference.

- [`e740158`](https://github.com/bigcommerce/catalyst/commit/e7401583603aae85d4adef23b4b72eeb96e11907) Thanks [@chanceaclark](https://github.com/chanceaclark)! - Show the global `--env-path` option in every subcommand's `--help` output.

- [`e5b4dee`](https://github.com/bigcommerce/catalyst/commit/e5b4dee1fc108d648b6110707b572c1fc9bc2e7c) Thanks [@chanceaclark](https://github.com/chanceaclark)! - Update the CLI with the new client id.

## 1.0.0-alpha.3

### Minor Changes

- [#2972](https://github.com/bigcommerce/catalyst/pull/2972) [`e681933`](https://github.com/bigcommerce/catalyst/commit/e681933ebbe798198e4c1b8f6f20f67dc4ec36ad) Thanks [@jorgemoya](https://github.com/jorgemoya)! - Auto-detect environment variables as deploy secrets.

## 1.0.0-alpha.2

### Patch Changes

- Fix CLI environment variable resolution for `deploy`, `build`, and `project` commands. The published dist was using stale `BIGCOMMERCE_*` env var names instead of the correct `CATALYST_*` names (`CATALYST_STORE_HASH`, `CATALYST_ACCESS_TOKEN`, `CATALYST_PROJECT_UUID`).

## 1.0.0-alpha.1

### Major Changes

- Introducing the Catalyst CLI (`@bigcommerce/catalyst`) — a command-line tool for building and deploying your Catalyst storefront to BigCommerce's Native Hosting infrastructure.

  ### Highlights
  - **Browser-based authentication** — Run `catalyst auth login` to authenticate via an OAuth device code flow. Credentials are stored locally in `.bigcommerce/project.json` for use by all subsequent commands. CI/CD environments can use `--store-hash` and `--access-token` flags or environment variables instead.
  - **Project management** — Create, link, and list BigCommerce infrastructure projects with `catalyst project create`, `catalyst project link`, and `catalyst project list`.
  - **Build & deploy** — `catalyst build` runs the OpenNext Cloudflare build pipeline and generates deployment artifacts. `catalyst deploy` bundles, uploads, and deploys your storefront with real-time progress streaming. Pass runtime secrets with `--secret KEY=VALUE`.
  - **Local preview** — `catalyst start` launches a local Cloudflare Workers preview of your built storefront via the OpenNext adapter.
  - **Live log tailing** — `catalyst logs tail` streams real-time application logs from your deployed storefront with color-coded log levels and multiple output formats.
  - **Smart credential resolution** — Configuration is resolved in priority order: CLI flags → `--env-file` → process environment variables → `.bigcommerce/project.json`.
  - **Telemetry** — Anonymous usage telemetry with session and correlation IDs for support. Opt out anytime with `catalyst telemetry disable`.

  ### Commands

  | Command                   | Description                                       |
  | ------------------------- | ------------------------------------------------- |
  | `catalyst auth login`     | Authenticate via browser OAuth flow               |
  | `catalyst auth logout`    | Remove stored credentials                         |
  | `catalyst auth whoami`    | Verify credentials and display store/project info |
  | `catalyst project create` | Create a new infrastructure project               |
  | `catalyst project link`   | Link to an existing infrastructure project        |
  | `catalyst project list`   | List infrastructure projects for your store       |
  | `catalyst build`          | Build your Catalyst project for deployment        |
  | `catalyst deploy`         | Build and deploy to BigCommerce Native Hosting    |
  | `catalyst start`          | Start a local Cloudflare Workers preview          |
  | `catalyst logs tail`      | Stream live logs from your deployment             |
  | `catalyst version`        | Display CLI, Node.js, and platform info           |
  | `catalyst telemetry`      | View or change telemetry collection status        |

  ### Getting started

  ```bash
  cd core
  pnpm add @bigcommerce/catalyst@alpha @opennextjs/cloudflare@1.17.3
  pnpm catalyst auth login
  pnpm catalyst project create
  pnpm catalyst deploy --secret BIGCOMMERCE_STORE_HASH=<hash> --secret BIGCOMMERCE_STOREFRONT_TOKEN=<token>
  ```

  For full documentation, see the [Native Hosting Overview](https://developer.bigcommerce.com/docs/storefront/catalyst/deployment/native-hosting/overview) and [CLI Reference](https://developer.bigcommerce.com/docs/storefront/catalyst/reference/cli).

## 1.0.0-alpha.0

### Major Changes

- [`acee114`](https://github.com/bigcommerce/catalyst/commit/acee114ca0ee7428e33b1db28a5b3b18914cde4b) Thanks [@chanceaclark](https://github.com/chanceaclark)! - Alpha version of the CLI
