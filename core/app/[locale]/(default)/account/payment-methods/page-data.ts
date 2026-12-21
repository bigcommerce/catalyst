import { BigCommerceGQLError, removeEdgesAndNodes } from '@bigcommerce/catalyst-client';
import { cache } from 'react';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { PaginationFragment } from '~/client/fragments/pagination';
import { graphql, VariablesOf } from '~/client/graphql';
import { revalidate } from '~/client/revalidate-target';
import { TAGS } from '~/client/tags';
import { addablePaymentMethodsTransformer } from '~/lib/account-payments/addable-payment-methods';

const PaymentMethodsSettingsQuery = graphql(`
  query PaymentMethodsSettingsQuery {
    site {
      storedInstrumentsManifest {
        appVersion
      }
      paymentMethods(first: 50) {
        edges {
          node {
            entityId
            name
            capabilities {
              vaulting {
                configuration {
                  isCustomerVaultingEnabled
                }
                actions {
                  isAddSupported
                  isEditSupported
                  isDeleteSupported
                }
                requirements {
                  isInitializationRequired
                }
              }
            }
          }
        }
      }
    }
  }
`);

// The store's saved payment method settings. They don't depend on the shopper, so they're cached
// like the header's data.
const getPaymentMethodsSettings = cache(async () => {
  const response = await client.fetch({
    document: PaymentMethodsSettingsQuery,
    fetchOptions: { next: { revalidate } },
  });

  const { paymentMethods, storedInstrumentsManifest } = response.data.site;

  return {
    paymentMethods: paymentMethods ? removeEdgesAndNodes(paymentMethods) : [],
    // The form for adding a payment method is a separate app. Its manifest is null while that
    // feature is turned off for the store.
    isAddFormAvailable: storedInstrumentsManifest != null,
  };
});

// Whether the store lets customers save payment methods: at least one enabled payment method has
// customer vaulting turned on. This decides whether My Account shows the payment methods page at
// all.
export const getIsPaymentMethodsEnabled = cache(async () => {
  const { paymentMethods } = await getPaymentMethodsSettings();

  return paymentMethods.some(
    (paymentMethod) =>
      paymentMethod.capabilities?.vaulting?.configuration.isCustomerVaultingEnabled === true,
  );
});

// The payment methods a shopper can add from My Account. Empty when there are none, or when the
// add form isn't available for the store.
export const getAddablePaymentMethods = cache(async () => {
  const { paymentMethods, isAddFormAvailable } = await getPaymentMethodsSettings();

  return isAddFormAvailable ? addablePaymentMethodsTransformer(paymentMethods) : [];
});

// Which actions a saved payment method supports, by the ID of the payment method it was saved
// with. A payment method that isn't in the map supports none of them.
export const getSavedPaymentMethodActions = cache(async () => {
  const { paymentMethods } = await getPaymentMethodsSettings();

  return new Map(
    paymentMethods.map(({ entityId, capabilities }) => [
      entityId,
      {
        canEdit: capabilities?.vaulting?.actions.isEditSupported === true,
        // Changing the default goes through the same API mutation as an edit.
        canSetDefault: capabilities?.vaulting?.actions.isEditSupported === true,
        canDelete: capabilities?.vaulting?.actions.isDeleteSupported === true,
      },
    ]),
  );
});

const GetStoredPaymentInstrumentsQuery = graphql(
  `
    query GetStoredPaymentInstrumentsQuery(
      $after: String
      $before: String
      $first: Int
      $last: Int
    ) {
      customer {
        storedPaymentInstruments(before: $before, after: $after, first: $first, last: $last) {
          pageInfo {
            ...PaginationFragment
          }
          defaultStoredPaymentInstrumentToken
          edges {
            node {
              token
              paymentMethodId
              details {
                __typename
                ... on StoredCard {
                  brand
                  last4
                  expires {
                    month
                    year
                  }
                  billingAddress {
                    firstName
                    lastName
                    address1
                    address2
                    city
                    stateOrProvince
                    postalCode
                    countryCode
                  }
                }
                ... on StoredPaypalAccount {
                  email
                }
                ... on StoredBankAccount {
                  maskedAccountNumber
                }
              }
            }
          }
        }
      }
    }
  `,
  [PaginationFragment],
);

// The API rejects a cursor that no longer points at one of the shopper's saved payment methods:
// a link from before a payment method was deleted, or a mistyped URL.
function isInvalidCursorError(error: unknown) {
  return (
    error instanceof BigCommerceGQLError &&
    error.errors.some(({ extensions }) => String(extensions?.code) === 'INVALID_CURSOR')
  );
}

async function fetchStoredPaymentInstruments(
  variables: VariablesOf<typeof GetStoredPaymentInstrumentsQuery>,
) {
  const customerAccessToken = await getSessionCustomerAccessToken();

  return client.fetch({
    document: GetStoredPaymentInstrumentsQuery,
    variables,
    customerAccessToken,
    fetchOptions: { cache: 'no-store', next: { tags: [TAGS.customer] } },
  });
}

// The arguments are separate strings, not one object, so that React's `cache` treats two calls for
// the same page as the same call and the page makes one request.
export const getStoredPaymentInstruments = cache(async (after = '', before = '', limit = 10) => {
  const paginationArgs = before ? { last: limit, before } : { first: limit, after };

  const response = await fetchStoredPaymentInstruments(paginationArgs).catch((error: unknown) => {
    if (!isInvalidCursorError(error)) {
      throw error;
    }

    // Show the first page instead of an error page.
    return fetchStoredPaymentInstruments({ first: limit });
  });

  const storedPaymentInstruments = response.data.customer?.storedPaymentInstruments;

  if (!storedPaymentInstruments) {
    return undefined;
  }

  return {
    pageInfo: storedPaymentInstruments.pageInfo,
    defaultToken: storedPaymentInstruments.defaultStoredPaymentInstrumentToken,
    instruments: removeEdgesAndNodes({ edges: storedPaymentInstruments.edges }),
  };
});
