import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { ButtonLink } from '@/vibes/soul/primitives/button-link';
import {
  PaymentMethodListItem,
  PaymentMethodListSection,
} from '@/vibes/soul/sections/payment-method-list-section';
import { defaultPageInfo, pageInfoTransformer } from '~/data-transformers/page-info-transformer';
import { getPaymentMethodName } from '~/lib/account-payments/payment-method-name';
import { storedPaymentInstrumentsTransformer } from '~/lib/account-payments/stored-payment-instrument-transformer';

import { DeletePaymentMethodButton } from './_components/delete-payment-method-button';
import { PaymentMethodAddedToast } from './_components/payment-method-added-toast';
import { SetDefaultPaymentMethodButton } from './_components/set-default-payment-method-button';
import { ADDED_SEARCH_PARAM } from './add/[paymentMethodId]/page-data';
import {
  getAddablePaymentMethods,
  getIsPaymentMethodsEnabled,
  getSavedPaymentMethodActions,
  getStoredPaymentInstruments,
} from './page-data';

interface Props {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    [key: string]: string | string[] | undefined;
    before?: string;
    after?: string;
  }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;

  const t = await getTranslations({ locale, namespace: 'Account.PaymentMethods' });

  return {
    title: t('title'),
  };
}

const bold = (chunks: React.ReactNode) => <span className="font-bold">{chunks}</span>;

async function getPaymentMethods(after?: string, before?: string) {
  const [data, actions, t] = await Promise.all([
    getStoredPaymentInstruments(after, before),
    getSavedPaymentMethodActions(),
    getTranslations('Account.PaymentMethods'),
  ]);

  if (!data) {
    return [];
  }

  return storedPaymentInstrumentsTransformer(data.instruments, data.defaultToken).map(
    ({ token, paymentMethodId, paymentMethod, isDefault }): PaymentMethodListItem => {
      const {
        canEdit = false,
        canDelete = false,
        canSetDefault = false,
      } = actions.get(paymentMethodId) ?? {};
      const name = getPaymentMethodName(paymentMethod, {
        card: t('card'),
        paypal: t('paypal'),
        bankAccount: t('bankAccount'),
        endingIn: t('endingIn'),
      });

      return {
        id: token,
        paymentMethod,
        isDefault,
        // An edit changes the billing address, which only a card has.
        editAction: canEdit && paymentMethod.type === 'card' && (
          <ButtonLink
            aria-label={t('editLabel', { name })}
            href={`/account/payment-methods/${encodeURIComponent(token)}/edit/`}
            size="small"
            variant="tertiary"
          >
            {t('edit')}
          </ButtonLink>
        ),
        deleteAction: canDelete && (
          <DeletePaymentMethodButton
            accessibleLabel={t('deleteLabel', { name })}
            cancelLabel={t('DeleteModal.cancel')}
            confirmLabel={t('DeleteModal.confirm')}
            label={t('delete')}
            modalMessage={t.rich('DeleteModal.content', { name, bold })}
            modalTitle={t('DeleteModal.title')}
            token={token}
          />
        ),
        // The card hides this for the payment method that is already the default.
        setDefaultAction: canSetDefault && (
          <SetDefaultPaymentMethodButton
            accessibleLabel={t('setAsDefaultLabel', { name })}
            label={t('setAsDefault')}
            token={token}
          />
        ),
      };
    },
  );
}

async function getPaginationInfo(after?: string, before?: string) {
  const data = await getStoredPaymentInstruments(after, before);

  return pageInfoTransformer(data?.pageInfo ?? defaultPageInfo);
}

export default async function PaymentMethods({ params, searchParams }: Props) {
  const { locale } = await params;

  setRequestLocale(locale);

  // The page exists only on stores that let customers save payment methods, so its URL can't be
  // reached directly when the sidebar link is hidden.
  if (!(await getIsPaymentMethodsEnabled())) {
    notFound();
  }

  const t = await getTranslations('Account.PaymentMethods');
  const { before, after, [ADDED_SEARCH_PARAM]: added } = await searchParams;
  const addablePaymentMethods = await getAddablePaymentMethods();
  const [firstAddablePaymentMethod] = addablePaymentMethods;

  // With one payment method to choose from, link straight to its form and skip the picker.
  const addHref =
    addablePaymentMethods.length === 1 && firstAddablePaymentMethod
      ? `/account/payment-methods/add/${encodeURIComponent(firstAddablePaymentMethod.id)}`
      : '/account/payment-methods/add/';

  return (
    <>
      {added != null && <PaymentMethodAddedToast message={t('Add.success')} />}
      <PaymentMethodListSection
        addHref={addablePaymentMethods.length > 0 ? addHref : undefined}
        addLabel={t('Add.title')}
        bankAccountLabel={t('bankAccount')}
        cardLabel={t('card')}
        defaultLabel={t('default')}
        emptyStateTitle={t('EmptyState.title')}
        endingInLabel={t('endingIn')}
        expiredLabel={t('expired')}
        expiresLabel={t('expires')}
        paginationInfo={getPaginationInfo(after, before)}
        paymentMethods={getPaymentMethods(after, before)}
        paypalLabel={t('paypal')}
        title={t('title')}
      />
    </>
  );
}
