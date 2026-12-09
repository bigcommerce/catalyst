'use server';

import { BigCommerceAuthError, BigCommerceGQLError } from '@bigcommerce/catalyst-client';
import { SubmissionResult } from '@conform-to/react';
import { parseWithZod } from '@conform-to/zod';
import { revalidateTag } from 'next/cache';
import { unstable_rethrow as rethrow } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { DynamicFormActionArgs } from '@/vibes/soul/form/dynamic-form';
import { Field, schema } from '@/vibes/soul/form/dynamic-form/schema';
import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';
import { TAGS } from '~/client/tags';
import { redirect } from '~/i18n/navigation-server';
import { serverToast } from '~/lib/server-toast';

import { getEditablePaymentMethod } from '../page-data';

const UpdateStoredPaymentInstrumentBillingAddressMutation = graphql(`
  mutation UpdateStoredPaymentInstrumentBillingAddressMutation(
    $input: UpdateStoredPaymentInstrumentInput!
  ) {
    customer {
      updateStoredPaymentInstrument(input: $input) {
        errors {
          message
        }
      }
    }
  }
`);

// The fields the API takes for a billing address. The first name, first address line, city and
// country are required by the API whatever the store's form settings say.
const billingAddressSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().optional(),
  company: z.string().optional(),
  phone: z.string().optional(),
  address1: z.string().min(1),
  address2: z.string().optional(),
  city: z.string().min(1),
  stateOrProvince: z.string().optional(),
  postalCode: z.string().optional(),
  countryCode: z.string().min(1),
});

type BillingAddress = z.infer<typeof billingAddressSchema>;

interface SavedBillingAddress {
  email: string | null;
  stateOrProvince: string | null;
  stateOrProvinceCode: string | null;
  countryCode: string;
}

function toBillingAddressInput(data: BillingAddress, current: SavedBillingAddress | null) {
  // The form takes the state as text. Its code is kept only while the state it belongs to is
  // unchanged, so the two can't disagree.
  const isSameState =
    current != null &&
    current.countryCode === data.countryCode &&
    (current.stateOrProvince ?? '') === (data.stateOrProvince ?? '');

  return {
    firstName: data.firstName,
    lastName: data.lastName ?? null,
    // The form has no email field, so the saved email is sent back unchanged.
    email: current?.email ?? null,
    company: data.company ?? null,
    phone: data.phone ?? null,
    address1: data.address1,
    address2: data.address2 ?? null,
    city: data.city,
    stateOrProvince: data.stateOrProvince ?? null,
    stateOrProvinceCode: isSameState ? current.stateOrProvinceCode : null,
    postalCode: data.postalCode ?? null,
    countryCode: data.countryCode,
  };
}

interface State {
  lastResult: SubmissionResult | null;
}

export async function updateBillingAddress<F extends Field>(
  token: string,
  { fields }: DynamicFormActionArgs<F>,
  _prevState: Awaited<State>,
  formData: FormData,
): Promise<State> {
  const t = await getTranslations('Account.PaymentMethods');
  const locale = await getLocale();
  const customerAccessToken = await getSessionCustomerAccessToken();

  const submission = parseWithZod(formData, { schema: schema(fields) });

  if (submission.status !== 'success') {
    return { lastResult: submission.reply() };
  }

  const fail = (messages: string[]) => ({ lastResult: submission.reply({ formErrors: messages }) });

  if (!customerAccessToken) {
    return fail([t('Errors.unauthorized')]);
  }

  const billingAddress = billingAddressSchema.safeParse(submission.value);

  if (!billingAddress.success) {
    return fail([t('Errors.updateFailed')]);
  }

  try {
    // Confirms the payment method is the shopper's and can be edited, and reads the parts of its
    // billing address that the form doesn't show.
    const paymentMethod = await getEditablePaymentMethod(token);

    if (!paymentMethod) {
      return fail([t('Errors.updateFailed')]);
    }

    const response = await client.fetch({
      document: UpdateStoredPaymentInstrumentBillingAddressMutation,
      customerAccessToken,
      fetchOptions: { cache: 'no-store' },
      variables: {
        input: {
          token,
          billingAddress: toBillingAddressInput(
            billingAddress.data,
            paymentMethod.instrument.details.billingAddress,
          ),
        },
      },
    });

    const result = response.data.customer.updateStoredPaymentInstrument;

    // The field is null while updating is turned off for the store.
    if (!result) {
      return fail([t('Errors.updateFailed')]);
    }

    if (result.errors.length > 0) {
      return fail(result.errors.map(({ message }) => message));
    }

    revalidateTag(TAGS.customer, { expire: 0 });

    // The shopper goes back to the list, which shows this message when it renders.
    await serverToast.success(t('Edit.success'));
  } catch (error) {
    rethrow(error);

    // eslint-disable-next-line no-console
    console.error(error);

    if (error instanceof BigCommerceAuthError) {
      return fail([t('Errors.unauthorized')]);
    }

    if (error instanceof BigCommerceGQLError) {
      return fail(error.errors.map(({ message }) => message));
    }

    return fail([t('Errors.updateFailed')]);
  }

  return redirect({ href: '/account/payment-methods', locale });
}
