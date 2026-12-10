import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { getAddablePaymentMethods } from '../../page-data';

import { AddPaymentMethodForm } from './_components/add-payment-method-form';
import { getAddPaymentMethodData } from './page-data';

interface Props {
  params: Promise<{ locale: string; paymentMethodId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Account.PaymentMethods.Add' });

  return {
    title: t('title'),
  };
}

export default async function AddPaymentMethod({ params }: Props) {
  const { locale, paymentMethodId: encodedPaymentMethodId } = await params;
  const paymentMethodId = decodeURIComponent(encodedPaymentMethodId);

  setRequestLocale(locale);

  // Only a payment method the shopper can add has a page. This also covers stores that don't let
  // customers save payment methods at all.
  const addablePaymentMethods = await getAddablePaymentMethods();
  const paymentMethod = addablePaymentMethods.find(({ id }) => id === paymentMethodId);

  if (!paymentMethod) {
    notFound();
  }

  const [t, data] = await Promise.all([
    getTranslations('Account.PaymentMethods.Add'),
    getAddPaymentMethodData(paymentMethod.id),
  ]);

  if (!data) {
    notFound();
  }

  return (
    <section className="w-full @container">
      <header className="mb-4 border-[var(--add-payment-method-border,hsl(var(--contrast-100)))] @2xl:min-h-[72px] @2xl:border-b">
        <h1 className="mb-4 hidden font-[family-name:var(--add-payment-method-title-font-family,var(--font-family-heading))] text-4xl font-medium leading-none tracking-tight text-[var(--add-payment-method-title,hsl(var(--foreground)))] @2xl:block">
          {t('title')}
        </h1>
      </header>
      <AddPaymentMethodForm
        cancelUrl={data.paymentMethodsUrl}
        key={`${locale}-${paymentMethod.id}`}
        scripts={data.scripts}
        storeContextData={data.storeContextData}
      />
    </section>
  );
}
