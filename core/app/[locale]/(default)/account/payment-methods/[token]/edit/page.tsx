/* eslint-disable react/jsx-no-bind */
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';

import { Field, FieldGroup } from '@/vibes/soul/form/dynamic-form/schema';
import { PaymentMethodCard } from '@/vibes/soul/primitives/payment-method-card';
import { addressFormErrorTranslations } from '@/vibes/soul/sections/address-list-section/schema';
import { toAccountPaymentsMicroappCountries } from '~/data-transformers/account-payments-countries';
import {
  formFieldTransformer,
  injectCountryCodeOptions,
} from '~/data-transformers/form-field-transformer';
import {
  ADDRESS_FORM_LAYOUT,
  transformFieldsToLayout,
} from '~/data-transformers/form-field-transformer/utils';
import { storedPaymentInstrumentsTransformer } from '~/lib/account-payments/stored-payment-instrument-transformer';
import { exists } from '~/lib/utils';

import { getIsPaymentMethodsEnabled } from '../../page-data';

import { updateBillingAddress } from './_actions/update-billing-address';
import { EditBillingAddressForm } from './_components/edit-billing-address-form';
import { getBillingAddressFormData, getEditablePaymentMethod } from './page-data';

interface Props {
  params: Promise<{ locale: string; token: string }>;
}

// The parts of an address a saved payment method can hold. A store's custom address fields have
// nowhere to be saved, so the form leaves them out.
const BILLING_ADDRESS_FIELD_IDS = new Set<number>(
  ADDRESS_FORM_LAYOUT.flatMap((row) => (Array.isArray(row) ? row : [row])),
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Account.PaymentMethods.Edit' });

  return {
    title: t('title'),
  };
}

export default async function EditPaymentMethod({ params }: Props) {
  const { locale, token: encodedToken } = await params;
  const token = decodeURIComponent(encodedToken);

  setRequestLocale(locale);

  if (!(await getIsPaymentMethodsEnabled())) {
    notFound();
  }

  const editable = await getEditablePaymentMethod(token);

  if (!editable) {
    notFound();
  }

  const [t, addressT, { addressFields, countries }] = await Promise.all([
    getTranslations('Account.PaymentMethods'),
    getTranslations('Account.Addresses'),
    getBillingAddressFormData(),
  ]);

  const [savedPaymentMethod] = storedPaymentInstrumentsTransformer(
    [editable.instrument],
    editable.defaultToken,
  );

  if (!savedPaymentMethod) {
    notFound();
  }

  const { billingAddress } = editable.instrument.details;
  const values: Record<string, string | null | undefined> = {
    firstName: billingAddress?.firstName,
    lastName: billingAddress?.lastName,
    company: billingAddress?.company,
    phone: billingAddress?.phone,
    address1: billingAddress?.address1,
    address2: billingAddress?.address2,
    city: billingAddress?.city,
    stateOrProvince: billingAddress?.stateOrProvince,
    postalCode: billingAddress?.postalCode,
    countryCode: billingAddress?.countryCode,
  };

  const prepareField = (field: Field): Field => {
    const withCountries = injectCountryCodeOptions(field, countries);
    const value = values[field.name];

    // Every field left in the form is a text field or the country select, which both take a
    // string as their starting value. The state field becomes a select in the browser when the
    // country has a list of states.
    return withCountries.type === 'text' || withCountries.type === 'select'
      ? { ...withCountries, defaultValue: value ?? '' }
      : withCountries;
  };

  const fields = transformFieldsToLayout(
    addressFields.filter(({ entityId }) => BILLING_ADDRESS_FIELD_IDS.has(entityId)),
    ADDRESS_FORM_LAYOUT,
  )
    .map((field): Field | FieldGroup<Field> | null => {
      if (Array.isArray(field)) {
        return field.map(formFieldTransformer).filter(exists).map(prepareField);
      }

      const transformed = formFieldTransformer(field);

      return transformed && prepareField(transformed);
    })
    .filter(exists);

  // The same states the add form offers. The option's value is the state's name, which is what
  // the API saves.
  const statesByCountry = Object.fromEntries(
    toAccountPaymentsMicroappCountries(countries)
      .filter(({ states }) => states.length > 0)
      .map(({ code, states }) => [code, states.map(({ name }) => ({ label: name, value: name }))]),
  );

  const action = updateBillingAddress.bind(null, token);

  return (
    <section className="w-full @container">
      <header className="mb-4 border-[var(--edit-payment-method-border,hsl(var(--contrast-100)))] @2xl:min-h-[72px] @2xl:border-b">
        <h1 className="mb-4 hidden font-[family-name:var(--edit-payment-method-title-font-family,var(--font-family-heading))] text-4xl font-medium leading-none tracking-tight text-[var(--edit-payment-method-title,hsl(var(--foreground)))] @2xl:block">
          {t('Edit.title')}
        </h1>
      </header>
      <div className="max-w-[480px] space-y-6">
        <PaymentMethodCard
          bankAccountLabel={t('bankAccount')}
          cardLabel={t('card')}
          defaultLabel={t('default')}
          endingInLabel={t('endingIn')}
          expiredLabel={t('expired')}
          expiresLabel={t('expires')}
          isDefault={savedPaymentMethod.isDefault}
          paymentMethod={savedPaymentMethod.paymentMethod}
          paypalLabel={t('paypal')}
        />
        <h2 className="text-lg font-semibold text-[var(--edit-payment-method-title,hsl(var(--foreground)))]">
          {t('Edit.billingAddress')}
        </h2>
        <EditBillingAddressForm
          action={action}
          cancelHref="/account/payment-methods"
          cancelLabel={t('Edit.cancel')}
          errorTranslations={addressFormErrorTranslations(addressT)}
          fields={fields}
          key={`${locale}-${token}`}
          statesByCountry={statesByCountry}
          submitLabel={t('Edit.submit')}
        />
      </div>
    </section>
  );
}
