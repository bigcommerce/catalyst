// TEMPORARY. Payment methods that report `isAddSupported: true` but can't be added from a headless
// storefront yet:
//
// - Stripe ACH, PayPal Commerce and BigCommerce Payments initialize through a storefront endpoint
//   that needs a Stencil session.
// - Adyen v2 and v3 have no client configuration in the GraphQL API.
// - PayPal and ACH (US bank account) methods from any other provider, such as Braintree, have no
//   form in the add payment method app. It shows its card form for them instead.
//
// The list only hides these methods from the "add payment method" flow. A shopper's saved payment
// methods from these providers still show, and can still be edited and deleted.
//
// Remove this file once `isAddSupported` accounts for headless storefronts.
const unsupportedAddMethodIds = new Set([
  'stripeocs.ach',
  'paypalcommerce.credit_card',
  'paypalcommerce.paypal',
  'bigcommerce_payments.credit_card',
  'bigcommerce_payments.paypal',
  'adyenv2.scheme',
  'adyenv3.scheme',
]);

// The part of a payment method ID after the provider, e.g. "ach" in "braintree.ach".
const unsupportedAddMethodTypes = new Set(['ach', 'paypal']);

export function isAddUnsupported(paymentMethodId: string) {
  const methodType = paymentMethodId.split('.')[1] ?? '';

  return unsupportedAddMethodIds.has(paymentMethodId) || unsupportedAddMethodTypes.has(methodType);
}
