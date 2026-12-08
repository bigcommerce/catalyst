---
"@bigcommerce/catalyst-core": minor
---

Let shoppers add a saved payment method from My Account.

- The payment methods page shows an "Add payment method" button when the store has at least one payment method that can be added.
- `/account/payment-methods/add/` lets the shopper choose the type of payment method. It is skipped when there is only one choice.
- `/account/payment-methods/add/[paymentMethodId]` shows the form. The form is rendered by BigCommerce's `storefront-account-payments` app, loaded from the store's `site.storedInstrumentsManifest` and styled with Soul's theme variables. After a save, the shopper returns to the payment methods page and sees a success message.

The vault access token and any provider initialization data are fetched from the browser by a server action, so they never appear in page HTML.

Some payment methods report that they can be added but don't work yet: some need a Stencil session, and the form has no PayPal or bank account fields for most providers. `core/lib/account-payments/unsupported-add-methods.ts` hides them from the add flow; saved payment methods from those providers still show.

The form's card fields only work on the channel's exact storefront URL over HTTPS. They don't work on `http://localhost:3000` or on any other domain, including another subdomain of the same site.
