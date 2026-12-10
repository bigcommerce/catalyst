import { PaymentMethod } from '@/vibes/soul/primitives/payment-method-card';

interface StoredCardDetails {
  __typename: 'StoredCard';
  brand: string;
  last4: string;
  expires: { month: number; year: number };
  billingAddress: {
    firstName: string;
    lastName: string | null;
    address1: string;
    address2: string | null;
    city: string;
    stateOrProvince: string | null;
    postalCode: string | null;
    countryCode: string;
  } | null;
}

interface StoredPaypalAccountDetails {
  __typename: 'StoredPaypalAccount';
  email: string;
}

interface StoredBankAccountDetails {
  __typename: 'StoredBankAccount';
  maskedAccountNumber: string;
}

export interface StoredPaymentInstrument {
  token: string;
  paymentMethodId: string;
  details: StoredCardDetails | StoredPaypalAccountDetails | StoredBankAccountDetails;
}

export interface SavedPaymentMethod {
  token: string;
  paymentMethodId: string;
  isDefault: boolean;
  paymentMethod: PaymentMethod;
}

function transformDetails(details: StoredPaymentInstrument['details']): PaymentMethod {
  switch (details.__typename) {
    case 'StoredCard':
      return {
        type: 'card',
        brand: details.brand,
        last4: details.last4,
        expiryMonth: details.expires.month,
        expiryYear: details.expires.year,
        billingAddress: details.billingAddress,
      };

    case 'StoredPaypalAccount':
      return { type: 'paypal', email: details.email };

    case 'StoredBankAccount':
      return { type: 'bank', maskedAccountNumber: details.maskedAccountNumber };
  }
}

// Maps stored payment instruments from the Storefront API to the props PaymentMethodCard takes.
// The default instrument moves to the front; the rest keep the order the API returned.
export function storedPaymentInstrumentsTransformer(
  instruments: StoredPaymentInstrument[],
  defaultToken: string | null,
): SavedPaymentMethod[] {
  return instruments
    .map((instrument) => ({
      token: instrument.token,
      paymentMethodId: instrument.paymentMethodId,
      isDefault: defaultToken != null && instrument.token === defaultToken,
      paymentMethod: transformDetails(instrument.details),
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}
