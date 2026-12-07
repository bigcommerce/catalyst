---
'@bigcommerce/catalyst-core': minor
---

Add a `PaymentMethodCard` primitive to Soul, in `core/vibes/soul/primitives/payment-method-card`. It displays one saved payment method (a card, a PayPal account or a bank account) with a default badge, an expired state for cards past their expiry month, and optional slots for edit, delete and set-default actions. Nothing renders it yet; it is the first piece of the My Account payment methods page.

`core/vitest.config.ts` now also runs `vibes/**/*.spec.{ts,tsx}` and resolves the `@/vibes` alias, so Soul components can have unit tests.
