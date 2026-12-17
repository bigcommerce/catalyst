'use client';

import { RATE_LIMITED_ERROR_DIGEST } from '@bigcommerce/catalyst-client';
import { clsx } from 'clsx';

import '../globals.css';

import { Error as ErrorSection } from '@/vibes/soul/sections/error';
import { fonts } from '~/app/fonts';

interface Props {
  error: Error & { digest?: string };
  // Refetches the server render, then resets the boundary. `reset` alone would rerender the error.
  retry: () => void;
}

// Renders when app/[locale]/layout.tsx fails. It replaces that layout, so it owns <html>/<body>
// and can't load translations.
export default function GlobalError({ error, retry }: Props) {
  const isBusy = error.digest === RATE_LIMITED_ERROR_DIGEST;

  return (
    <html className={clsx(fonts.map((f) => f.variable))} lang="en">
      <body className="flex min-h-screen flex-col">
        <ErrorSection
          ctaAction={retry}
          subtitle={isBusy ? 'Please try again in a moment.' : 'Please try again later.'}
          title={isBusy ? "We're experiencing high traffic" : 'There was a server error!'}
        />
      </body>
    </html>
  );
}
