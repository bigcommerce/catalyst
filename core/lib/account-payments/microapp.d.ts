// Types for the Payments team's `storefront-account-payments` microapp, which renders the "add
// payment method" form. Its scripts define `window.BigCommerce.renderAccountPayments`.
import type { CSSProperties } from 'react';

export interface AccountPaymentsState {
  code: string;
  name: string;
  value: string;
}

export interface AccountPaymentsCountry {
  code: string;
  label: string;
  states?: AccountPaymentsState[];
  value: string;
}

// The result of the `createVaultInitialization` mutation, minus its errors. The microapp reads
// `clientConfiguration.clientConfigType` to tell the providers apart.
export interface AccountPaymentsInitializationData {
  token?: string | null;
  clientConfiguration?: ({ clientConfigType: string } & Record<string, unknown>) | null;
}

export interface AccountPaymentsStoreContextData {
  countries: AccountPaymentsCountry[];
  paymentsUrl: string;
  storeHash: string;
  storeLocale: string;
  vaultToken: string;
  shopperId: string;
  customerEmail: string;
  currencyCode: string;
  // Where the microapp sends the shopper after a save, and where its Cancel link points.
  paymentMethodsUrl: string;
  paymentMethodId: string;
  storefrontApiBaseUrl: string;
  paymentProviderInitializationData?: AccountPaymentsInitializationData;
}

export interface AccountPaymentsAppStyles {
  inputBase?: CSSProperties;
  inputValidationError?: CSSProperties;
  inputValidationSuccess?: CSSProperties;
  submitButton?: CSSProperties;
  cancelButton?: CSSProperties;
  label?: CSSProperties;
  inputWrapper?: CSSProperties;
  validationError?: CSSProperties;
  heading?: CSSProperties;
  formRow?: CSSProperties;
  formActions?: CSSProperties;
}

export interface RenderAccountPaymentsArgs {
  storeContextData: AccountPaymentsStoreContextData;
  styles: AccountPaymentsAppStyles;
  errorHandler: (message: string) => void;
}

declare global {
  interface Window {
    BigCommerce?: {
      renderAccountPayments?: (args: RenderAccountPaymentsArgs) => void;
    };
  }
}
