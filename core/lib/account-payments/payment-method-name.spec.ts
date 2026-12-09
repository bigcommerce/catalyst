import { describe, expect, it } from 'vitest';

import { getPaymentMethodName } from './payment-method-name';

const labels = {
  card: 'Card',
  paypal: 'PayPal',
  bankAccount: 'Bank account',
  endingIn: 'ending in',
};

describe('getPaymentMethodName', () => {
  it('names a card by its brand and last digits', () => {
    expect(
      getPaymentMethodName(
        { type: 'card', brand: 'VISA', last4: '4242', expiryMonth: 12, expiryYear: 2030 },
        labels,
      ),
    ).toBe('Visa ending in 4242');
  });

  it('falls back to a generic label when the brand is unknown', () => {
    expect(
      getPaymentMethodName(
        { type: 'card', brand: 'UNKNOWN', last4: '9999', expiryMonth: 6, expiryYear: 2029 },
        labels,
      ),
    ).toBe('Card ending in 9999');
  });

  it('names a PayPal account by its email', () => {
    expect(getPaymentMethodName({ type: 'paypal', email: 'shopper@example.com' }, labels)).toBe(
      'PayPal (shopper@example.com)',
    );
  });

  it('names a bank account by its last digits', () => {
    expect(getPaymentMethodName({ type: 'bank', maskedAccountNumber: '****6789' }, labels)).toBe(
      'Bank account ending in 6789',
    );
  });
});
