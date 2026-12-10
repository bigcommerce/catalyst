import { ReactNode } from 'react';

import { Stream, Streamable } from '@/vibes/soul/lib/streamable';
import { ButtonLink } from '@/vibes/soul/primitives/button-link';
import { CursorPagination, CursorPaginationInfo } from '@/vibes/soul/primitives/cursor-pagination';
import {
  PaymentMethod,
  PaymentMethodCard,
  PaymentMethodCardProps,
  PaymentMethodCardSkeleton,
} from '@/vibes/soul/primitives/payment-method-card';
import * as Skeleton from '@/vibes/soul/primitives/skeleton';

export interface PaymentMethodListItem {
  id: string;
  paymentMethod: PaymentMethod;
  isDefault?: boolean;
  editAction?: ReactNode;
  deleteAction?: ReactNode;
  setDefaultAction?: ReactNode;
}

type CardLabels = Pick<
  PaymentMethodCardProps,
  | 'defaultLabel'
  | 'expiredLabel'
  | 'expiresLabel'
  | 'endingInLabel'
  | 'cardLabel'
  | 'paypalLabel'
  | 'bankAccountLabel'
>;

export interface PaymentMethodListSectionProps extends CardLabels {
  title?: string;
  paymentMethods: Streamable<PaymentMethodListItem[]>;
  paginationInfo?: Streamable<CursorPaginationInfo>;
  /** When set, an "add" link shows in the header and in the empty state. */
  addHref?: string;
  addLabel?: string;
  emptyStateTitle?: string;
  placeholderCount?: number;
}

// eslint-disable-next-line valid-jsdoc
/**
 * This component supports various CSS variables for theming. Here's a comprehensive list, along
 * with their default values:
 *
 * ```css
 * :root {
 *   --payment-method-list-section-border: hsl(var(--contrast-100));
 *   --payment-method-list-section-title-font-family: var(--font-family-heading);
 *   --payment-method-list-section-title: hsl(var(--foreground));
 *   --payment-method-list-section-empty-state-title: hsl(var(--foreground));
 * }
 * ```
 */
export function PaymentMethodListSection({
  title = 'Payment methods',
  paymentMethods: streamablePaymentMethods,
  paginationInfo,
  addHref,
  addLabel = 'Add payment method',
  emptyStateTitle = "You don't have any saved payment methods",
  placeholderCount = 2,
  ...cardLabels
}: PaymentMethodListSectionProps) {
  return (
    <section className="group/payment-method-list w-full @container">
      <header className="mb-4 border-[var(--payment-method-list-section-border,hsl(var(--contrast-100)))] @2xl:min-h-[72px] @2xl:border-b">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="hidden font-[family-name:var(--payment-method-list-section-title-font-family,var(--font-family-heading))] text-4xl font-medium leading-none tracking-tight text-[var(--payment-method-list-section-title,hsl(var(--foreground)))] @2xl:block">
            {title}
          </h1>
          {addHref != null && (
            <Stream fallback={null} value={streamablePaymentMethods}>
              {(paymentMethods) =>
                paymentMethods.length > 0 && (
                  <ButtonLink href={addHref} size="small" variant="tertiary">
                    {addLabel}
                  </ButtonLink>
                )
              }
            </Stream>
          )}
        </div>
      </header>
      <Stream
        fallback={<PaymentMethodListSkeleton placeholderCount={placeholderCount} />}
        value={streamablePaymentMethods}
      >
        {(paymentMethods) => {
          if (paymentMethods.length === 0) {
            return (
              <div className="py-20">
                <div className="mx-auto flex max-w-2xl flex-col items-center gap-5">
                  <h2 className="text-center text-lg font-semibold text-[var(--payment-method-list-section-empty-state-title,hsl(var(--foreground)))]">
                    {emptyStateTitle}
                  </h2>
                  {addHref != null && (
                    <ButtonLink className="w-fit" href={addHref}>
                      {addLabel}
                    </ButtonLink>
                  )}
                </div>
              </div>
            );
          }

          return (
            <ul className="grid grid-cols-1 gap-4 pt-1 @2xl:grid-cols-2">
              {paymentMethods.map(({ id, ...item }) => (
                <li className="flex" key={id}>
                  <PaymentMethodCard {...cardLabels} {...item} />
                </li>
              ))}
            </ul>
          );
        }}
      </Stream>
      {paginationInfo && <CursorPagination info={paginationInfo} />}
    </section>
  );
}

function PaymentMethodListSkeleton({ placeholderCount }: { placeholderCount: number }) {
  return (
    <Skeleton.Root
      className="grid grid-cols-1 gap-4 pt-1 group-has-[[data-pending]]/payment-method-list:animate-pulse @2xl:grid-cols-2"
      pending
    >
      {Array.from({ length: placeholderCount }).map((_, index) => (
        <PaymentMethodCardSkeleton key={index} />
      ))}
    </Skeleton.Root>
  );
}
