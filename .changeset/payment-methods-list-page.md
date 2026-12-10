---
"@bigcommerce/catalyst-core": minor
---

Add saved payment methods to My Account. Shoppers can view, add, edit and delete their saved cards, PayPal accounts and bank accounts, and choose a default.

- `/account/payment-methods/` lists saved payment methods ten at a time, marks the default and any expired card, and shows an empty state when there are none. The page and its "Payment methods" link in the account menu (between Addresses and Account) only appear on stores where at least one payment method lets customers save their details. On other stores the link is hidden and the page returns a 404.
- **Add payment method** shows when the store has at least one payment method that can be added. `/account/payment-methods/add/` lets the shopper choose the type of payment method, and is skipped when there is only one choice. `/account/payment-methods/add/[paymentMethodId]` shows the form. After a save, the shopper returns to the payment methods page and sees a success message.
- **Edit** opens `/account/payment-methods/[token]/edit/`, where shoppers update a saved card's billing address. The form is prefilled and uses the store's address form fields, without any custom fields. PayPal and bank accounts have no billing address, so they have no Edit link. To change a card's number or expiry date, a shopper deletes it and adds a new one.
- **Delete** opens a confirmation modal first.
- **Set as default** shows on every saved payment method except the current default. There is no way to remove the default, because the API can only promote a payment method.
- Edit, delete and set-default only show when the store's payment method supports them (`isEditSupported` for edit and set-default, `isDeleteSupported` for delete). Each shows a success message when it works and the API's error message when it fails.

The add form is rendered by BigCommerce's `storefront-account-payments` app, loaded from the store's `site.storedInstrumentsManifest` and styled with Soul's theme variables. The vault access token and any provider initialization data are fetched from the browser by a server action, so they never appear in page HTML.

The form's card fields only work on the channel's exact storefront URL over HTTPS. They don't work on `http://localhost:3000` or on any other domain, including another subdomain of the same site.

Some payment methods report that they can be added but don't work yet: some need a Stencil session, and the form has no PayPal or bank account fields for most providers. `core/lib/account-payments/unsupported-add-methods.ts` hides them from the add flow; saved payment methods from those providers still show.

Saved payment methods come from the `customer.storedPaymentInstruments` field of the Storefront GraphQL API, which returns them newest first. The default is moved to the top of the page it falls on, so with more than ten saved methods it is not always the first item on page one.

New and changed components:

- `PaymentMethodCard` in `core/vibes/soul/primitives/payment-method-card` displays one saved payment method with a default badge, an expired state for cards past their expiry month, and optional edit, delete and set-default actions.
- `PaymentMethodListSection` in `core/vibes/soul/sections/payment-method-list-section` lists them.
- `DynamicForm` takes a new optional `statesByCountry` prop. The edit form uses it to show the selected country's states as a list, or a text field for a country without any.
- `core/vitest.config.ts` now also runs `vibes/**/*.spec.{ts,tsx}` and resolves the `@/vibes` alias, so Soul components can have unit tests.
