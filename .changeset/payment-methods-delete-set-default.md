---
"@bigcommerce/catalyst-core": minor
---

Let shoppers delete a saved payment method and choose their default from the My Account payment methods page.

- **Delete** opens a confirmation modal first.
- **Set as default** shows on every saved payment method except the current default. There is no way to remove the default, because the API can only promote a payment method.
- Each action shows a success message and reloads the list. A failure shows the API's error message.
- A button only shows when the store's payment method supports that action (`isDeleteSupported`, and `isEditSupported` for the default).
