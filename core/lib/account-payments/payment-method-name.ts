import { PaymentMethod } from '@/vibes/soul/primitives/payment-method-card';
import {
  formatAccountNumberEnding,
  formatCardBrand,
} from '@/vibes/soul/primitives/payment-method-card/format';

interface Labels {
  // Used in place of the brand when the API could not identify it, e.g. "Card".
  card: string;
  paypal: string;
  bankAccount: string;
  // Joins the name to the last digits, e.g. "ending in".
  endingIn: string;
}

// A short name for a saved payment method, such as "Visa ending in 4242". It tells payment
// methods apart in confirmation messages and in button labels read by screen readers.
export function getPaymentMethodName(paymentMethod: PaymentMethod, labels: Labels) {
  switch (paymentMethod.type) {
    case 'card':
      return `${formatCardBrand(paymentMethod.brand) ?? labels.card} ${labels.endingIn} ${paymentMethod.last4}`;

    case 'paypal':
      return `${labels.paypal} (${paymentMethod.email})`;

    case 'bank':
      return `${labels.bankAccount} ${labels.endingIn} ${formatAccountNumberEnding(paymentMethod.maskedAccountNumber)}`;
  }
}
