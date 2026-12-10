import 'server-only';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';

const CreateVaultAccessTokenMutation = graphql(`
  mutation CreateVaultAccessTokenMutation {
    customer {
      storedPaymentInstruments {
        createVaultAccessToken {
          vaultAccessToken
          errors {
            message
          }
        }
      }
    }
  }
`);

// Creates a short-lived token that lets the shopper's browser save a payment method with the
// payments service. It is a secret: return it only to the signed-in shopper, and never render it
// into a page.
export async function getVaultAccessToken() {
  const customerAccessToken = await getSessionCustomerAccessToken();

  const { data } = await client.fetch({
    document: CreateVaultAccessTokenMutation,
    customerAccessToken,
    fetchOptions: { cache: 'no-store' },
  });

  const result = data.customer.storedPaymentInstruments.createVaultAccessToken;

  // The field is null while the feature is turned off for the store.
  if (!result) {
    throw new Error('Vault access tokens are not available for this store');
  }

  if (result.errors.length > 0) {
    throw new Error(
      `Failed to create a vault access token: ${result.errors.map(({ message }) => message).join(', ')}`,
    );
  }

  if (!result.vaultAccessToken) {
    throw new Error('Failed to create a vault access token: no token returned');
  }

  return result.vaultAccessToken;
}
