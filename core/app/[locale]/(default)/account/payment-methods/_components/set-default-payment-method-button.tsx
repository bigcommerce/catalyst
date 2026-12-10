'use client';

import { useActionState, useEffect } from 'react';

import { Button } from '@/vibes/soul/primitives/button';
import { toast } from '@/vibes/soul/primitives/toaster';

import { setDefaultPaymentMethod } from '../_actions/set-default-payment-method';

interface Props {
  token: string;
  label: string;
  // Read by screen readers in place of `label`, to say which payment method becomes the default.
  accessibleLabel: string;
}

export function SetDefaultPaymentMethodButton({ token, label, accessibleLabel }: Props) {
  const [state, formAction, isPending] = useActionState(setDefaultPaymentMethod, {});

  useEffect(() => {
    if (state.error) {
      toast.error(state.error.message);
    }
  }, [state.error]);

  return (
    <form action={formAction}>
      <input name="token" type="hidden" value={token} />
      <Button
        aria-label={accessibleLabel}
        loading={isPending}
        size="small"
        type="submit"
        variant="tertiary"
      >
        {label}
      </Button>
    </form>
  );
}
