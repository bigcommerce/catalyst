'use client';

import { DynamicForm, DynamicFormAction } from '@/vibes/soul/form/dynamic-form';
import { Field, FieldGroup, FormErrorTranslationMap } from '@/vibes/soul/form/dynamic-form/schema';
import { useRouter } from '~/i18n/routing';

interface Props {
  action: DynamicFormAction<Field>;
  fields: Array<Field | FieldGroup<Field>>;
  statesByCountry: Record<string, Array<{ label: string; value: string }>>;
  errorTranslations?: FormErrorTranslationMap;
  submitLabel: string;
  cancelLabel: string;
  cancelHref: string;
}

export function EditBillingAddressForm({
  action,
  fields,
  statesByCountry,
  errorTranslations,
  submitLabel,
  cancelLabel,
  cancelHref,
}: Props) {
  const router = useRouter();

  return (
    <DynamicForm
      action={action}
      buttonSize="small"
      cancelLabel={cancelLabel}
      errorTranslations={errorTranslations}
      fields={fields}
      onCancel={() => router.push(cancelHref)}
      statesByCountry={statesByCountry}
      submitLabel={submitLabel}
    />
  );
}
