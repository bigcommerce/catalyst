'use server';

import { BigCommerceAuthError } from '@bigcommerce/catalyst-client';

import { getSessionCustomerAccessToken } from '~/auth';
import { getVaultAccessToken } from '~/lib/account-payments/get-vault-access-token';
import { getVaultInitialization } from '~/lib/account-payments/get-vault-initialization';
import type { AccountPaymentsInitializationData } from '~/lib/account-payments/microapp';

import { getAddablePaymentMethods } from '../../../page-data';

export type VaultSessionResult =
  | {
      status: 'success';
      vaultToken: string;
      initializationData?: AccountPaymentsInitializationData;
    }
  | { status: 'unauthorized' }
  | { status: 'error' };

// Returns the secrets the add form needs to save a payment method for the signed-in shopper: a
// vault token and, for providers that need one, an initialization. The add form's component calls
// this from the browser, which keeps both out of the page's HTML.
export async function createVaultSession(paymentMethodId: string): Promise<VaultSessionResult> {
  if (!(await getSessionCustomerAccessToken())) {
    return { status: 'unauthorized' };
  }

  try {
    const addablePaymentMethods = await getAddablePaymentMethods();
    const paymentMethod = addablePaymentMethods.find(({ id }) => id === paymentMethodId);

    if (!paymentMethod) {
      return { status: 'error' };
    }

    const [vaultToken, initializationData] = await Promise.all([
      getVaultAccessToken(),
      paymentMethod.isInitializationRequired ? getVaultInitialization(paymentMethodId) : undefined,
    ]);

    return { status: 'success', vaultToken, initializationData };
  } catch (error) {
    if (error instanceof BigCommerceAuthError) {
      return { status: 'unauthorized' };
    }

    // eslint-disable-next-line no-console
    console.error(error);

    return { status: 'error' };
  }
}
