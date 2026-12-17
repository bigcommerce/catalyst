'use client';

import { RATE_LIMITED_ERROR_DIGEST } from '@bigcommerce/catalyst-client';
import { useTranslations } from 'next-intl';

import { Error as ErrorSection } from '@/vibes/soul/sections/error';

interface Props {
  error: Error & { digest?: string };
  retry: () => void;
}

export default function Error({ error, retry }: Props) {
  const t = useTranslations('Error');
  const isBusy = error.digest === RATE_LIMITED_ERROR_DIGEST;

  return (
    <ErrorSection
      ctaAction={retry}
      ctaLabel={t('cta')}
      subtitle={isBusy ? t('Busy.subtitle') : t('subtitle')}
      title={isBusy ? t('Busy.title') : t('title')}
    />
  );
}
