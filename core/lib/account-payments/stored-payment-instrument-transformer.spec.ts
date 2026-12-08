import { describe, expect, it } from 'vitest';

import {
  StoredPaymentInstrument,
  storedPaymentInstrumentsTransformer,
} from './stored-payment-instrument-transformer';

const billingAddress = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  address1: '1 Main St',
  address2: null,
  city: 'Austin',
  stateOrProvince: 'Texas',
  postalCode: '78701',
  countryCode: 'US',
};

const cardDetails = {
  __typename: 'StoredCard' as const,
  brand: 'VISA',
  last4: '4242',
  expires: { month: 4, year: 2029 },
  billingAddress,
};

const card: StoredPaymentInstrument = {
  token: 'card-token',
  paymentMethodId: 'braintree.credit_card',
  details: cardDetails,
};

const paypal: StoredPaymentInstrument = {
  token: 'paypal-token',
  paymentMethodId: 'braintree.paypal',
  details: { __typename: 'StoredPaypalAccount', email: 'ada@example.com' },
};

const bank: StoredPaymentInstrument = {
  token: 'bank-token',
  paymentMethodId: 'braintree.ach',
  details: { __typename: 'StoredBankAccount', maskedAccountNumber: '56789' },
};

describe('storedPaymentInstrumentsTransformer', () => {
  it('maps a stored card, keeping its billing address', () => {
    expect(storedPaymentInstrumentsTransformer([card], null)).toStrictEqual([
      {
        token: 'card-token',
        paymentMethodId: 'braintree.credit_card',
        isDefault: false,
        paymentMethod: {
          type: 'card',
          brand: 'VISA',
          last4: '4242',
          expiryMonth: 4,
          expiryYear: 2029,
          billingAddress,
        },
      },
    ]);
  });

  it('maps a stored card that has no billing address', () => {
    const [result] = storedPaymentInstrumentsTransformer(
      [{ ...card, details: { ...cardDetails, billingAddress: null } }],
      null,
    );

    expect(result?.paymentMethod).toMatchObject({ type: 'card', billingAddress: null });
  });

  it('maps a PayPal account and a bank account', () => {
    const result = storedPaymentInstrumentsTransformer([paypal, bank], null);

    expect(result.map(({ paymentMethod }) => paymentMethod)).toStrictEqual([
      { type: 'paypal', email: 'ada@example.com' },
      { type: 'bank', maskedAccountNumber: '56789' },
    ]);
  });

  it('marks the default instrument and moves it to the front', () => {
    const result = storedPaymentInstrumentsTransformer([card, paypal, bank], 'bank-token');

    expect(result.map(({ token, isDefault }) => [token, isDefault])).toStrictEqual([
      ['bank-token', true],
      ['card-token', false],
      ['paypal-token', false],
    ]);
  });

  it('marks nothing as default when there is no default token', () => {
    const result = storedPaymentInstrumentsTransformer([card, paypal], null);

    expect(result.map(({ token }) => token)).toStrictEqual(['card-token', 'paypal-token']);
    expect(result.some(({ isDefault }) => isDefault)).toBe(false);
  });

  it('marks nothing as default when the default is not in this page of results', () => {
    const result = storedPaymentInstrumentsTransformer([card, paypal], 'another-token');

    expect(result.some(({ isDefault }) => isDefault)).toBe(false);
  });

  it('returns an empty list for no instruments', () => {
    expect(storedPaymentInstrumentsTransformer([], 'card-token')).toStrictEqual([]);
  });
});
