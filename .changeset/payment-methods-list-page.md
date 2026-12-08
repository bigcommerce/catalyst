---
"@bigcommerce/catalyst-core": minor
---

Add a payment methods page to My Account at `/account/payment-methods/`. It lists the shopper's saved cards, PayPal accounts and bank accounts ten at a time, marks the default and any expired card, and shows an empty state when there are none.

The page and its "Payment methods" link in the account menu (between Addresses and Account) only appear on stores where at least one payment method lets customers save their details. On other stores the link is hidden and the page returns a 404.

The page is read-only for now: adding, editing, deleting and changing the default payment method are not part of this change. The new `PaymentMethodListSection` in `core/vibes/soul/sections/payment-method-list-section` already accepts those actions.

Saved payment methods come from the `customer.storedPaymentInstruments` field of the Storefront GraphQL API, which returns them newest first. The default is moved to the top of the page it falls on, so with more than ten saved methods it is not always the first item on page one.
