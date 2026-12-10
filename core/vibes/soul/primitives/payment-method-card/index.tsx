import { clsx } from 'clsx';
import { ReactNode } from 'react';

import { Badge } from '@/vibes/soul/primitives/badge';
import * as Skeleton from '@/vibes/soul/primitives/skeleton';

import {
  formatAccountNumberEnding,
  formatCardBrand,
  formatCardExpiry,
  isCardExpired,
} from './format';
import { PaymentMethodIcon } from './payment-method-icon';

export interface PaymentMethodBillingAddress {
  firstName: string;
  lastName?: string | null;
  address1: string;
  address2?: string | null;
  city: string;
  stateOrProvince?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
}

export interface CardPaymentMethod {
  type: 'card';
  /** As the API returns it, e.g. "VISA". */
  brand: string;
  last4: string;
  expiryMonth: number;
  expiryYear: number;
  billingAddress?: PaymentMethodBillingAddress | null;
}

export interface PaypalPaymentMethod {
  type: 'paypal';
  email: string;
}

export interface BankPaymentMethod {
  type: 'bank';
  /** The trailing characters of the account number, as the API returns them. */
  maskedAccountNumber: string;
}

export type PaymentMethod = CardPaymentMethod | PaypalPaymentMethod | BankPaymentMethod;

export interface PaymentMethodCardProps {
  paymentMethod: PaymentMethod;
  isDefault?: boolean;
  /**
   * Action slots. Pass a slot only when the payment method supports that action; an omitted slot
   * renders nothing. `setDefaultAction` is also hidden when `isDefault` is true.
   */
  editAction?: ReactNode;
  deleteAction?: ReactNode;
  setDefaultAction?: ReactNode;
  defaultLabel?: string;
  expiredLabel?: string;
  expiresLabel?: string;
  /** Read by screen readers in place of the "••••" mask, e.g. "ending in". */
  endingInLabel?: string;
  /** Shown in place of the brand when the API could not identify it. */
  cardLabel?: string;
  paypalLabel?: string;
  bankAccountLabel?: string;
  /** Overrides the current time when working out whether a card has expired. */
  now?: Date;
  className?: string;
}

// eslint-disable-next-line valid-jsdoc
/**
 * This component supports various CSS variables for theming. Here's a comprehensive list, along
 * with their default values:
 *
 * ```css
 * :root {
 *   --payment-method-card-background: hsl(var(--background));
 *   --payment-method-card-border: hsl(var(--contrast-100));
 *   --payment-method-card-font-family: var(--font-family-body);
 *   --payment-method-card-title: hsl(var(--foreground));
 *   --payment-method-card-info: hsl(var(--contrast-500));
 *   --payment-method-card-icon: hsl(var(--foreground));
 *   --payment-method-card-expired: hsl(var(--error));
 * }
 * ```
 */
export function PaymentMethodCard({
  paymentMethod,
  isDefault = false,
  editAction,
  deleteAction,
  setDefaultAction,
  defaultLabel = 'Default',
  expiredLabel = 'Expired',
  expiresLabel = 'Expires',
  endingInLabel = 'ending in',
  cardLabel = 'Card',
  paypalLabel = 'PayPal',
  bankAccountLabel = 'Bank account',
  now,
  className,
}: PaymentMethodCardProps) {
  const isExpired =
    paymentMethod.type === 'card' &&
    isCardExpired({ month: paymentMethod.expiryMonth, year: paymentMethod.expiryYear }, now);
  const visibleSetDefaultAction = isDefault ? null : setDefaultAction;
  const hasActions = [editAction, deleteAction, visibleSetDefaultAction].some(
    (action) => action != null && action !== false,
  );

  return (
    <article
      className={clsx(
        'flex w-full flex-col gap-4 rounded-xl border border-[var(--payment-method-card-border,hsl(var(--contrast-100)))] bg-[var(--payment-method-card-background,hsl(var(--background)))] p-5 font-[family-name:var(--payment-method-card-font-family,var(--font-family-body))] @container',
        className,
      )}
      data-expired={isExpired ? '' : undefined}
      data-payment-method-type={paymentMethod.type}
    >
      <div className="flex items-start gap-4">
        <PaymentMethodIcon
          brand={paymentMethod.type === 'card' ? paymentMethod.brand : undefined}
          className="h-8 w-8 shrink-0 text-[var(--payment-method-card-icon,hsl(var(--foreground)))]"
          type={paymentMethod.type}
        />
        <div className="min-w-0 flex-1 space-y-1 text-sm text-[var(--payment-method-card-info,hsl(var(--contrast-500)))]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="font-semibold text-[var(--payment-method-card-title,hsl(var(--foreground)))]">
              <PaymentMethodTitle
                bankAccountLabel={bankAccountLabel}
                cardLabel={cardLabel}
                endingInLabel={endingInLabel}
                paymentMethod={paymentMethod}
                paypalLabel={paypalLabel}
              />
            </p>
            {isDefault && <Badge>{defaultLabel}</Badge>}
            {isExpired && <Badge variant="error">{expiredLabel}</Badge>}
          </div>
          <PaymentMethodDetails
            expiresLabel={expiresLabel}
            isExpired={isExpired}
            paymentMethod={paymentMethod}
          />
        </div>
      </div>
      {hasActions && (
        <div className="flex flex-wrap gap-1">
          {editAction}
          {deleteAction}
          {visibleSetDefaultAction}
        </div>
      )}
    </article>
  );
}

function MaskedNumber({ endingInLabel, value }: { endingInLabel: string; value: string }) {
  return (
    <>
      <span aria-hidden>••••</span>
      <span className="sr-only">{endingInLabel}</span> {value}
    </>
  );
}

function PaymentMethodTitle({
  paymentMethod,
  endingInLabel,
  cardLabel,
  paypalLabel,
  bankAccountLabel,
}: {
  paymentMethod: PaymentMethod;
  endingInLabel: string;
  cardLabel: string;
  paypalLabel: string;
  bankAccountLabel: string;
}) {
  switch (paymentMethod.type) {
    case 'card':
      return (
        <>
          {formatCardBrand(paymentMethod.brand) ?? cardLabel}{' '}
          <MaskedNumber endingInLabel={endingInLabel} value={paymentMethod.last4} />
        </>
      );

    case 'paypal':
      return paypalLabel;

    case 'bank':
      return (
        <>
          {bankAccountLabel}{' '}
          <MaskedNumber
            endingInLabel={endingInLabel}
            value={formatAccountNumberEnding(paymentMethod.maskedAccountNumber)}
          />
        </>
      );
  }
}

function PaymentMethodDetails({
  paymentMethod,
  expiresLabel,
  isExpired,
}: {
  paymentMethod: PaymentMethod;
  expiresLabel: string;
  isExpired: boolean;
}) {
  switch (paymentMethod.type) {
    case 'card': {
      const { billingAddress } = paymentMethod;

      return (
        <>
          <p
            className={clsx(
              isExpired && 'text-[var(--payment-method-card-expired,hsl(var(--error)))]',
            )}
          >
            {expiresLabel}{' '}
            {formatCardExpiry({ month: paymentMethod.expiryMonth, year: paymentMethod.expiryYear })}
          </p>
          {billingAddress != null && (
            <>
              <p>{[billingAddress.firstName, billingAddress.lastName].filter(Boolean).join(' ')}</p>
              <p>{formatShortAddress(billingAddress)}</p>
            </>
          )}
        </>
      );
    }

    case 'paypal':
      return <p className="break-all">{paymentMethod.email}</p>;

    case 'bank':
      return null;
  }
}

function formatShortAddress(address: PaymentMethodBillingAddress) {
  const region = [address.stateOrProvince, address.postalCode].filter(Boolean).join(' ');

  return [address.address1, address.city, region, address.countryCode].filter(Boolean).join(', ');
}

export function PaymentMethodCardSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton.Root
      className={clsx(
        'flex w-full flex-col gap-4 rounded-xl border border-[var(--payment-method-card-border,hsl(var(--contrast-100)))] p-5',
        className,
      )}
      pending
    >
      <div className="flex items-start gap-4">
        <Skeleton.Box className="h-8 w-8 shrink-0 rounded" />
        <div className="flex-1 space-y-1 text-sm">
          <Skeleton.Text characterCount={16} className="rounded" />
          <Skeleton.Text characterCount={12} className="rounded" />
        </div>
      </div>
    </Skeleton.Root>
  );
}
