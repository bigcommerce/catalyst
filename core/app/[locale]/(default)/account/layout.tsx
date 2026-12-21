import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PropsWithChildren } from 'react';

import { SidebarMenu } from '@/vibes/soul/sections/sidebar-menu';
import { StickySidebarLayout } from '@/vibes/soul/sections/sticky-sidebar-layout';

import { getIsPaymentMethodsEnabled } from './payment-methods/page-data';

interface Props extends PropsWithChildren {
  params: Promise<{ locale: string }>;
}

export default async function Layout({ children, params }: Props) {
  const { locale } = await params;

  setRequestLocale(locale);

  const t = await getTranslations('Account.Layout');

  // Streamed, so the sidebar never holds up the page. The check is cached, so it is rarely slow.
  // If it fails, the link stays hidden and the rest of My Account still works.
  const streamableLinks = getIsPaymentMethodsEnabled()
    .catch(() => false)
    .then((isPaymentMethodsEnabled) => [
      { href: '/account/orders/', label: t('orders') },
      { href: '/account/addresses/', label: t('addresses') },
      ...(isPaymentMethodsEnabled
        ? [{ href: '/account/payment-methods/', label: t('paymentMethods') }]
        : []),
      { href: '/account/settings/', label: t('settings') },
      { href: '/account/wishlists/', label: t('wishlists') },
      { href: '/logout', label: t('logout'), prefetch: 'none' as const },
    ]);

  return (
    <StickySidebarLayout
      sidebar={<SidebarMenu links={streamableLinks} placeholderCount={6} />}
      sidebarSize="small"
    >
      {children}
    </StickySidebarLayout>
  );
}
