import 'server-only';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';

// A provider's client configuration is passed to the microapp as is. Add a fragment here when the
// API gains a provider; keep the `clientConfigType` alias, which the microapp reads to tell the
// providers apart.
const CreateVaultInitializationMutation = graphql(`
  mutation CreateVaultInitializationMutation($input: CreateVaultInitializationInput!) {
    customer {
      storedPaymentInstruments {
        createVaultInitialization(input: $input) {
          token
          clientConfiguration {
            clientConfigType: __typename
            ... on SquareV2ClientConfiguration {
              applicationId
              locationId
              environment
            }
            ... on StripeOcsClientConfiguration {
              publishableKey
              connectedAccountId
            }
          }
          errors {
            message
          }
        }
      }
    }
  }
`);

// Starts a vaulting session with a payment provider that needs one before its form can render.
// Call it only for a payment method whose `isInitializationRequired` is true; the API fails for
// any other.
export async function getVaultInitialization(paymentMethodId: string) {
  const customerAccessToken = await getSessionCustomerAccessToken();

  const { data } = await client.fetch({
    document: CreateVaultInitializationMutation,
    variables: { input: { paymentMethodId } },
    customerAccessToken,
    fetchOptions: { cache: 'no-store' },
  });

  const result = data.customer.storedPaymentInstruments.createVaultInitialization;

  // The field is null while the feature is turned off for the store.
  if (!result) {
    throw new Error('Vault initialization is not available for this store');
  }

  if (result.errors.length > 0) {
    throw new Error(
      `Failed to create a vault initialization: ${result.errors.map(({ message }) => message).join(', ')}`,
    );
  }

  return { token: result.token, clientConfiguration: result.clientConfiguration };
}
