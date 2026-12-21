'use server';

import { BigCommerceAuthError, BigCommerceGQLError } from '@bigcommerce/catalyst-client';
import { SubmissionResult } from '@conform-to/react';
import { parseWithZod } from '@conform-to/zod';
import { revalidateTag } from 'next/cache';
import { unstable_rethrow as rethrow } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';
import { TAGS } from '~/client/tags';
import { serverToast } from '~/lib/server-toast';

import { paymentMethodTokenSchema } from './schema';

const DeleteStoredPaymentInstrumentMutation = graphql(`
  mutation DeleteStoredPaymentInstrumentMutation($input: DeleteStoredPaymentInstrumentInput!) {
    customer {
      deleteStoredPaymentInstrument(input: $input) {
        errors {
          message
        }
      }
    }
  }
`);

interface State {
  lastResult: SubmissionResult | null;
}

export async function deletePaymentMethod(
  prevState: Awaited<State>,
  formData: FormData,
): Promise<State> {
  const t = await getTranslations('Account.PaymentMethods');
  const customerAccessToken = await getSessionCustomerAccessToken();
  const submission = parseWithZod(formData, { schema: paymentMethodTokenSchema });

  if (submission.status !== 'success') {
    return { lastResult: submission.reply() };
  }

  if (!customerAccessToken) {
    return { lastResult: submission.reply({ formErrors: [t('Errors.unauthorized')] }) };
  }

  try {
    const response = await client.fetch({
      document: DeleteStoredPaymentInstrumentMutation,
      customerAccessToken,
      fetchOptions: { cache: 'no-store' },
      variables: { input: { token: submission.value.token } },
    });

    const result = response.data.customer.deleteStoredPaymentInstrument;

    // The field is null while deleting is turned off for the store.
    if (!result) {
      return { lastResult: submission.reply({ formErrors: [t('Errors.deleteFailed')] }) };
    }

    if (result.errors.length > 0) {
      return {
        lastResult: submission.reply({ formErrors: result.errors.map(({ message }) => message) }),
      };
    }

    revalidateTag(TAGS.customer, { expire: 0 });

    // The card that holds this form disappears once the list reloads, so the message is queued on
    // the server and shown by the next render.
    await serverToast.success(t('deleteSuccess'));

    return { lastResult: submission.reply() };
  } catch (error) {
    rethrow(error);

    // eslint-disable-next-line no-console
    console.error(error);

    if (error instanceof BigCommerceAuthError) {
      return { lastResult: submission.reply({ formErrors: [t('Errors.unauthorized')] }) };
    }

    if (error instanceof BigCommerceGQLError) {
      return {
        lastResult: submission.reply({ formErrors: error.errors.map(({ message }) => message) }),
      };
    }

    return { lastResult: submission.reply({ formErrors: [t('Errors.deleteFailed')] }) };
  }
}
