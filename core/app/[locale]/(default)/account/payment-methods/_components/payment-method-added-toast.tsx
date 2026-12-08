'use client';

import { useEffect, useRef } from 'react';

import { toast } from '@/vibes/soul/primitives/toaster';
import { usePathname, useRouter } from '~/i18n/navigation-client';

// The add form sends the shopper back to the list with an "added" marker in the URL. This shows
// the success message once, then removes the marker so a reload doesn't show it again.
export function PaymentMethodAddedToast({ message }: { message: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const hasShown = useRef(false);

  useEffect(() => {
    if (hasShown.current) {
      return;
    }

    hasShown.current = true;
    toast.success(message);
    router.replace(pathname, { scroll: false });
  }, [message, pathname, router]);

  return null;
}
