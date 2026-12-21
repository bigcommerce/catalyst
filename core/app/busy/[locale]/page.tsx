import { clsx } from 'clsx';
import { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import '../../../globals.css';

import { Error as ErrorSection } from '@/vibes/soul/sections/error';
import { fonts } from '~/app/fonts';

interface Props {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;

  const t = await getTranslations({ locale, namespace: 'Error.Busy' });

  return {
    title: t('title'),
    robots: { index: false },
  };
}

// The proxy rewrites here when the store is rate limited. It sits outside app/[locale] so it
// skips that layout's API calls, which would be rate limited too.
export default async function Busy({ params }: Props) {
  const { locale } = await params;

  const t = await getTranslations({ locale, namespace: 'Error.Busy' });

  return (
    <html className={clsx(fonts.map((f) => f.variable))} lang={locale}>
      <body className="flex min-h-screen flex-col">
        <ErrorSection subtitle={t('subtitle')} title={t('title')} />
      </body>
    </html>
  );
}
