---
"@bigcommerce/catalyst-core": minor
---

Add an edit page for saved cards at `/account/payment-methods/[token]/edit/`, where shoppers update a card's billing address.

- Saved cards get an **Edit** link on the My Account payment methods page when the store's payment method supports editing (`isEditSupported`). PayPal and bank accounts have no billing address, so they have no link.
- The page shows the card as a read-only summary above a billing address form. The form is prefilled and uses the store's address form fields, without any custom fields.
- The state field is a list of the selected country's states, the same as on the add form, and a text field for a country without one. `DynamicForm` takes a new optional `statesByCountry` prop for this.
- A successful save returns the shopper to the list with a success message. Field errors and the API's error messages show on the form.
- The page returns a 404 when the payment method doesn't exist, isn't a card, or doesn't support editing.
- To change a card's number or expiry date, a shopper deletes it and adds a new one.
