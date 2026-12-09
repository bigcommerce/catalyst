import { cache } from 'react';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';
import { revalidate } from '~/client/revalidate-target';
import { TAGS } from '~/client/tags';
import { FormFieldsFragment } from '~/data-transformers/form-field-transformer/fragment';

import { getSavedPaymentMethodActions } from '../../page-data';

const PAGE_SIZE = 50;
// A shopper can have up to 500 saved payment methods.
const MAX_PAGES = 10;

const StoredPaymentInstrumentsForEditQuery = graphql(`
  query StoredPaymentInstrumentsForEditQuery($first: Int, $after: String) {
    customer {
      storedPaymentInstruments(first: $first, after: $after) {
        pageInfo {
          hasNextPage
          endCursor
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
                  email
                  company
                  address1
                  address2
                  city
                  stateOrProvince
                  stateOrProvinceCode
                  postalCode
                  countryCode
                  phone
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
`);

async function fetchStoredPaymentInstrumentsPage(after: string | null) {
  const customerAccessToken = await getSessionCustomerAccessToken();

  const response = await client.fetch({
    document: StoredPaymentInstrumentsForEditQuery,
    variables: { first: PAGE_SIZE, after },
    customerAccessToken,
    fetchOptions: { cache: 'no-store', next: { tags: [TAGS.customer] } },
  });

  return response.data.customer?.storedPaymentInstruments;
}

// The API has no lookup by token, so this reads the shopper's saved payment methods a page at a
// time until it finds the one asked for.
const findStoredPaymentInstrument = cache(async (token: string) => {
  let after: string | null = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    // Each page needs the cursor from the page before it.
    // eslint-disable-next-line no-await-in-loop
    const storedPaymentInstruments = await fetchStoredPaymentInstrumentsPage(after);

    if (!storedPaymentInstruments) {
      return undefined;
    }

    const instrument = storedPaymentInstruments.edges?.find(({ node }) => node.token === token);

    if (instrument) {
      return {
        instrument: instrument.node,
        defaultToken: storedPaymentInstruments.defaultStoredPaymentInstrumentToken,
      };
    }

    const { hasNextPage, endCursor } = storedPaymentInstruments.pageInfo;

    if (!hasNextPage || !endCursor) {
      return undefined;
    }

    after = endCursor;
  }

  return undefined;
});

// A saved payment method the shopper can edit: it belongs to them, its payment method supports
// editing, and it is a card. Only a card has a billing address, which is all an edit can change.
export const getEditablePaymentMethod = cache(async (token: string) => {
  const [found, actions] = await Promise.all([
    findStoredPaymentInstrument(token),
    getSavedPaymentMethodActions(),
  ]);

  if (!found || actions.get(found.instrument.paymentMethodId)?.canEdit !== true) {
    return undefined;
  }

  const { instrument, defaultToken } = found;
  const { details } = instrument;

  if (details.__typename !== 'StoredCard') {
    return undefined;
  }

  return { instrument: { ...instrument, details }, defaultToken };
});

const BillingAddressFormQuery = graphql(
  `
    query BillingAddressFormQuery {
      site {
        settings {
          formFields {
            shippingAddress {
              ...FormFieldsFragment
            }
          }
        }
      }
      geography {
        countries {
          code
          name
          statesOrProvinces {
            name
            abbreviation
          }
        }
      }
    }
  `,
  [FormFieldsFragment],
);

// The store's address form fields and countries. They don't depend on the shopper.
export const getBillingAddressFormData = cache(async () => {
  const response = await client.fetch({
    document: BillingAddressFormQuery,
    fetchOptions: { next: { revalidate } },
  });

  return {
    addressFields: response.data.site.settings?.formFields.shippingAddress ?? [],
    countries: response.data.geography.countries ?? [],
  };
});
