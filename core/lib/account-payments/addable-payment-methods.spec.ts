import { describe, expect, it } from 'vitest';

import { addablePaymentMethodsTransformer } from './addable-payment-methods';

function paymentMethod(
  entityId: string,
  {
    isCustomerVaultingEnabled = true,
    isAddSupported = true,
    isInitializationRequired = false,
  } = {},
) {
  return {
    entityId,
    name: `Name of ${entityId}`,
    capabilities: {
      vaulting: {
        configuration: { isCustomerVaultingEnabled },
        actions: { isAddSupported },
        requirements: { isInitializationRequired },
      },
    },
  };
}

describe('addablePaymentMethodsTransformer', () => {
  it('keeps a method that customers can save and the API can add', () => {
    expect(addablePaymentMethodsTransformer([paymentMethod('braintree.credit_card')])).toEqual([
      {
        id: 'braintree.credit_card',
        name: 'Name of braintree.credit_card',
        isInitializationRequired: false,
      },
    ]);
  });

  it('carries over whether the provider needs initialization', () => {
    const [method] = addablePaymentMethodsTransformer([
      paymentMethod('squarev2.credit_card', { isInitializationRequired: true }),
    ]);

    expect(method?.isInitializationRequired).toBe(true);
  });

  it('drops a method that customers cannot save', () => {
    expect(
      addablePaymentMethodsTransformer([
        paymentMethod('braintree.credit_card', { isCustomerVaultingEnabled: false }),
      ]),
    ).toEqual([]);
  });

  it('drops a method the API cannot add', () => {
    expect(
      addablePaymentMethodsTransformer([
        paymentMethod('braintree.credit_card', { isAddSupported: false }),
      ]),
    ).toEqual([]);
  });

  it('drops a method without the vaulting capability', () => {
    expect(
      addablePaymentMethodsTransformer([
        { entityId: 'bigcommerce.store_credit', name: 'Store Credit', capabilities: null },
        {
          entityId: 'braintree.venmo',
          name: 'Venmo',
          capabilities: { vaulting: null },
        },
      ]),
    ).toEqual([]);
  });

  it('drops a method that cannot be added from a headless storefront yet', () => {
    const methods = addablePaymentMethodsTransformer([
      paymentMethod('paypalcommerce.paypal'),
      paymentMethod('adyenv3.scheme'),
      paymentMethod('stripeocs.ach'),
      paymentMethod('stripeocs.credit_card'),
    ]);

    expect(methods.map(({ id }) => id)).toEqual(['stripeocs.credit_card']);
  });

  it('drops PayPal and bank account methods, which the add form has no fields for', () => {
    const methods = addablePaymentMethodsTransformer([
      paymentMethod('braintree.credit_card'),
      paymentMethod('braintree.paypal'),
      paymentMethod('braintree.ach'),
    ]);

    expect(methods.map(({ id }) => id)).toEqual(['braintree.credit_card']);
  });
});
