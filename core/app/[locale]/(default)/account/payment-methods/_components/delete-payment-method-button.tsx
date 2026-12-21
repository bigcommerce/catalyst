'use client';

import { ReactNode, useState } from 'react';

import { FormStatus } from '@/vibes/soul/form/form-status';
import { Button } from '@/vibes/soul/primitives/button';
import { Modal } from '~/components/modal';
import { useModalForm } from '~/components/modal/modal-form-provider';

import { deletePaymentMethod } from '../_actions/delete-payment-method';
import { paymentMethodTokenSchema } from '../_actions/schema';

interface Props {
  token: string;
  label: string;
  // Read by screen readers in place of `label`, to say which payment method the button deletes.
  accessibleLabel: string;
  modalTitle: string;
  modalMessage: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
}

function DeletePaymentMethodForm({ token, message }: { token: string; message: ReactNode }) {
  const { state, form } = useModalForm(paymentMethodTokenSchema);

  return (
    <>
      {message}
      <input name="token" type="hidden" value={token} />
      {state.lastResult?.status === 'error' && (
        <div className="mt-4">
          {form.errors?.map((error, index) => (
            <FormStatus key={index} type="error">
              {error}
            </FormStatus>
          ))}
        </div>
      )}
    </>
  );
}

// A delete button that asks the shopper to confirm in a modal before deleting.
export function DeletePaymentMethodButton({
  token,
  label,
  accessibleLabel,
  modalTitle,
  modalMessage,
  cancelLabel,
  confirmLabel,
}: Props) {
  const [isOpen, setOpen] = useState(false);

  return (
    <Modal
      buttons={[
        { label: cancelLabel, type: 'cancel' },
        { label: confirmLabel, type: 'submit', variant: 'danger' },
      ]}
      form={{ action: deletePaymentMethod, onSuccess: () => setOpen(false) }}
      hideHeader
      isOpen={isOpen}
      setOpen={setOpen}
      title={modalTitle}
      trigger={
        <Button aria-label={accessibleLabel} size="small" variant="tertiary">
          {label}
        </Button>
      }
    >
      <DeletePaymentMethodForm message={modalMessage} token={token} />
    </Modal>
  );
}
