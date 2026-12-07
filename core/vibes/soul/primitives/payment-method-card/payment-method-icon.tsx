import { CreditCard, Landmark } from 'lucide-react';
import { ComponentType, SVGProps } from 'react';

import { AmericanExpressIcon } from '~/components/footer/payment-icons/american-express';
import { MastercardIcon } from '~/components/footer/payment-icons/mastercard';
import { PayPalIcon } from '~/components/footer/payment-icons/paypal';
import { VisaIcon } from '~/components/footer/payment-icons/visa';

import { normalizeBrand } from './format';

const brandIcons: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  AMERICAN_EXPRESS: AmericanExpressIcon,
  AMEX: AmericanExpressIcon,
  MASTERCARD: MastercardIcon,
  VISA: VisaIcon,
};

interface Props {
  type: 'card' | 'paypal' | 'bank';
  brand?: string;
  className?: string;
}

// The logo is decorative: the card always prints the brand or method name as text next to it.
export function PaymentMethodIcon({ type, brand, className }: Props) {
  if (type === 'paypal') {
    return <PayPalIcon aria-hidden aria-label={undefined} className={className} role={undefined} />;
  }

  if (type === 'bank') {
    return <Landmark aria-hidden className={className} strokeWidth={1.5} />;
  }

  const BrandIcon = brand != null ? brandIcons[normalizeBrand(brand)] : undefined;

  if (BrandIcon) {
    return <BrandIcon aria-hidden aria-label={undefined} className={className} role={undefined} />;
  }

  return <CreditCard aria-hidden className={className} strokeWidth={1.5} />;
}
