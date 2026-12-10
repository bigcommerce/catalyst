'use server';

import { BigCommerceAuthError, BigCommerceGQLError } from '@bigcommerce/catalyst-client';
import { revalidateTag } from 'next/cache';
import { unstable_rethrow as rethrow } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';
import { TAGS } from '~/client/tags';
import { serverToast } from '~/lib/server-toast';

import { paymentMethodTokenSchema } from './schema';

const SetDefaultStoredPaymentInstrumentMutation = graphql(`
  mutation SetDefaultStoredPaymentInstrumentMutation($input: UpdateStoredPaymentInstrumentInput!) {
    customer {
      updateStoredPaymentInstrument(input: $input) {
        errors {
          message
        }
      }
    }
  }
`);

export interface SetDefaultPaymentMethodState {
  // Set when the last attempt failed. `id` changes on every failure, so the same message can be
  // shown again.
  error?: { id: number; message: string };
}

// Makes a saved payment method the shopper's default. The API can only promote a payment method;
// there is no way to leave the shopper without a default.
export async function setDefaultPaymentMethod(
  _prevState: Awaited<SetDefaultPaymentMethodState>,
  formData: FormData,
): Promise<SetDefaultPaymentMethodState> {
  const t = await getTranslations('Account.PaymentMethods');
  const fail = (message: string) => ({ error: { id: Date.now(), message } });

  const customerAccessToken = await getSessionCustomerAccessToken();
  const input = paymentMethodTokenSchema.safeParse({ token: formData.get('token') });

  if (!input.success) {
    return fail(t('Errors.setDefaultFailed'));
  }

  if (!customerAccessToken) {
    return fail(t('Errors.unauthorized'));
  }

  try {
    const response = await client.fetch({
      document: SetDefaultStoredPaymentInstrumentMutation,
      customerAccessToken,
      fetchOptions: { cache: 'no-store' },
      variables: { input: { token: input.data.token, setAsDefault: true } },
    });

    const result = response.data.customer.updateStoredPaymentInstrument;

    // The field is null while updating is turned off for the store.
    if (!result) {
      return fail(t('Errors.setDefaultFailed'));
    }

    if (result.errors.length > 0) {
      return fail(result.errors.map(({ message }) => message).join(' '));
    }

    // The list reloads and reads the new default from the API, so nothing is assumed here.
    revalidateTag(TAGS.customer, { expire: 0 });

    await serverToast.success(t('setDefaultSuccess'));

    return {};
  } catch (error) {
    rethrow(error);

    // eslint-disable-next-line no-console
    console.error(error);

    if (error instanceof BigCommerceAuthError) {
      return fail(t('Errors.unauthorized'));
    }

    if (error instanceof BigCommerceGQLError) {
      return fail(error.errors.map(({ message }) => message).join(' '));
    }

    return fail(t('Errors.setDefaultFailed'));
  }
}
