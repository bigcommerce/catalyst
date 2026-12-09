import { getLocale } from 'next-intl/server';

import { getSessionCustomerAccessToken } from '~/auth';
import { client } from '~/client';
import { graphql } from '~/client/graphql';
import { toAccountPaymentsMicroappCountries } from '~/data-transformers/account-payments-countries';
import { getPathname } from '~/i18n/navigation-server';
import { getPreferredCurrencyCode } from '~/lib/currency';

const AddPaymentMethodQuery = graphql(`
  query AddPaymentMethodQuery {
    customer {
      entityId
      email
    }
    geography {
      countries {
        code
        name
        statesOrProvinces {
          abbreviation
          name
        }
      }
    }
    site {
      settings {
        url {
          paymentBaseUrl
        }
      }
      currencies {
        edges {
          node {
            code
            isDefault
          }
        }
      }
      storedInstrumentsManifest {
        scripts {
          src
          integrity
        }
      }
    }
  }
`);

// Added to the list page's URL when the add form sends the shopper back after a save, so the list
// page can show a success message.
export const ADDED_SEARCH_PARAM = 'added';

// Everything the add form needs except its secrets. The vault token and the provider's
// initialization data are fetched from the browser by a server action, so they never appear in
// the page's HTML.
export async function getAddPaymentMethodData(paymentMethodId: string) {
  const customerAccessToken = await getSessionCustomerAccessToken();

  const [{ data }, locale, preferredCurrencyCode, storefrontApiBaseUrl] = await Promise.all([
    client.fetch({
      document: AddPaymentMethodQuery,
      customerAccessToken,
      fetchOptions: { cache: 'no-store' },
    }),
    getLocale(),
    getPreferredCurrencyCode(),
    client.getCanonicalUrl(),
  ]);

  const { customer, site } = data;
  const scripts = site.storedInstrumentsManifest?.scripts;
  const paymentsUrl = site.settings?.url.paymentBaseUrl;

  const currencies = (site.currencies.edges ?? []).map(({ node }) => node);
  const currencyCode =
    currencies.find(({ code }) => code === preferredCurrencyCode)?.code ??
    currencies.find(({ isDefault }) => isDefault)?.code;

  if (!customer || !scripts?.length || !paymentsUrl || !currencyCode) {
    return undefined;
  }

  const paymentMethodsUrl = await getPathname({ href: '/account/payment-methods/', locale });

  return {
    scripts,
    paymentMethodsUrl,
    storeContextData: {
      countries: toAccountPaymentsMicroappCountries(data.geography.countries ?? []),
      paymentsUrl,
      storeHash: process.env.BIGCOMMERCE_STORE_HASH ?? '',
      storeLocale: locale,
      shopperId: customer.entityId.toString(),
      customerEmail: customer.email,
      currencyCode,
      // The add form uses one URL both after a save and for its Cancel link. The component that
      // mounts it points Cancel back at the plain list URL.
      paymentMethodsUrl: `${paymentMethodsUrl}?${ADDED_SEARCH_PARAM}=1`,
      paymentMethodId,
      storefrontApiBaseUrl,
    },
  };
}
