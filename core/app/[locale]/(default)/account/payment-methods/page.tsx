import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import {
  PaymentMethodListItem,
  PaymentMethodListSection,
} from '@/vibes/soul/sections/payment-method-list-section';
import { defaultPageInfo, pageInfoTransformer } from '~/data-transformers/page-info-transformer';
import { storedPaymentInstrumentsTransformer } from '~/lib/account-payments/stored-payment-instrument-transformer';

import { PaymentMethodAddedToast } from './_components/payment-method-added-toast';
import { ADDED_SEARCH_PARAM } from './add/[paymentMethodId]/page-data';
import {
  getAddablePaymentMethods,
  getIsPaymentMethodsEnabled,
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

async function getPaymentMethods(after?: string, before?: string) {
  const data = await getStoredPaymentInstruments(after, before);

  if (!data) {
    return [];
  }

  return storedPaymentInstrumentsTransformer(data.instruments, data.defaultToken).map(
    ({ token, paymentMethod, isDefault }): PaymentMethodListItem => ({
      id: token,
      paymentMethod,
      isDefault,
    }),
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
