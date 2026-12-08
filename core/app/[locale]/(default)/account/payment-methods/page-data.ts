import { removeEdgesAndNodes } from '@bigcommerce/catalyst-client';
import { cache } from 'react';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { PaginationFragment } from '~/client/fragments/pagination';
import { graphql } from '~/client/graphql';
import { revalidate } from '~/client/revalidate-target';
import { TAGS } from '~/client/tags';

const PaymentMethodsNavQuery = graphql(`
  query PaymentMethodsNavQuery {
    site {
      paymentMethods(first: 50) {
        edges {
          node {
            capabilities {
              vaulting {
                configuration {
                  isCustomerVaultingEnabled
                }
              }
            }
          }
        }
      }
    }
  }
`);

// Whether the store lets customers save payment methods: at least one enabled payment method has
// customer vaulting turned on. This decides whether My Account shows the payment methods page at
// all. It doesn't depend on the shopper, so it's cached like the header's data.
export const getIsPaymentMethodsEnabled = cache(async () => {
  const response = await client.fetch({
    document: PaymentMethodsNavQuery,
    fetchOptions: { next: { revalidate } },
  });

  const paymentMethods = response.data.site.paymentMethods;

  if (!paymentMethods) {
    return false;
  }

  return removeEdgesAndNodes(paymentMethods).some(
    (paymentMethod) =>
      paymentMethod.capabilities?.vaulting?.configuration.isCustomerVaultingEnabled === true,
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

interface Pagination {
  after?: string;
  before?: string;
  limit?: number;
}

export const getStoredPaymentInstruments = cache(
  async ({ before = '', after = '', limit = 10 }: Pagination) => {
    const customerAccessToken = await getSessionCustomerAccessToken();
    const paginationArgs = before ? { last: limit, before } : { first: limit, after };

    const response = await client.fetch({
      document: GetStoredPaymentInstrumentsQuery,
      variables: { ...paginationArgs },
      customerAccessToken,
      fetchOptions: { cache: 'no-store', next: { tags: [TAGS.customer] } },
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
  },
);
