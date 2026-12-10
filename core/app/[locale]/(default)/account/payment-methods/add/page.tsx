import { ChevronRight } from 'lucide-react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { Link } from '~/components/link';
import { redirect } from '~/i18n/navigation-server';

import { getAddablePaymentMethods } from '../page-data';

interface Props {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Account.PaymentMethods.Add' });

  return {
    title: t('title'),
  };
}

// Lets the shopper choose which kind of payment method to add. With a single choice there is
// nothing to pick, so it goes straight to that payment method's form.
export default async function ChoosePaymentMethod({ params }: Props) {
  const { locale } = await params;

  setRequestLocale(locale);

  const addablePaymentMethods = await getAddablePaymentMethods();
  const [onlyPaymentMethod] = addablePaymentMethods;

  if (!onlyPaymentMethod) {
    notFound();
  }

  if (addablePaymentMethods.length === 1) {
    return redirect({
      href: `/account/payment-methods/add/${encodeURIComponent(onlyPaymentMethod.id)}`,
      locale,
    });
  }

  const t = await getTranslations('Account.PaymentMethods.Add');

  return (
    <section className="w-full @container">
      <header className="mb-4 border-[var(--add-payment-method-border,hsl(var(--contrast-100)))] @2xl:min-h-[72px] @2xl:border-b">
        <h1 className="mb-4 hidden font-[family-name:var(--add-payment-method-title-font-family,var(--font-family-heading))] text-4xl font-medium leading-none tracking-tight text-[var(--add-payment-method-title,hsl(var(--foreground)))] @2xl:block">
          {t('title')}
        </h1>
      </header>
      <p className="mb-4 text-sm text-[var(--add-payment-method-info,hsl(var(--contrast-500)))]">
        {t('choose')}
      </p>
      <ul aria-label={t('choose')} className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
        {addablePaymentMethods.map(({ id, name }) => (
          <li key={id}>
            <Link
              className="flex items-center justify-between gap-4 rounded-xl border border-[var(--add-payment-method-border,hsl(var(--contrast-100)))] p-5 font-semibold text-[var(--add-payment-method-title,hsl(var(--foreground)))] ring-[var(--add-payment-method-focus,hsl(var(--primary)))] transition-colors hover:border-[var(--add-payment-method-border-hover,hsl(var(--contrast-300)))] focus-visible:outline-0 focus-visible:ring-2"
              href={`/account/payment-methods/add/${encodeURIComponent(id)}`}
            >
              {name}
              <ChevronRight aria-hidden className="h-5 w-5 shrink-0" strokeWidth={1.5} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
