import { BigCommerceGQLError } from '@bigcommerce/catalyst-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Field } from '@/vibes/soul/form/dynamic-form/schema';

interface FetchConfig {
  variables?: { input: { token: string; billingAddress: Record<string, unknown> } };
  customerAccessToken?: string;
}

const fetch = vi.fn<(config: FetchConfig) => Promise<unknown>>();
const getSessionCustomerAccessToken = vi.fn<() => Promise<string | undefined>>();
const getEditablePaymentMethod = vi.fn<(token: string) => Promise<unknown>>();
const getBillingAddressFormData = vi.fn<() => Promise<unknown>>();
const revalidateTag = vi.fn();
const toastSuccess = vi.fn<(message: string) => Promise<void>>();
const redirect = vi.fn<(args: { href: string; locale: string }) => never>();

vi.mock('~/client', () => ({
  client: { fetch: (config: FetchConfig) => fetch(config) },
}));

vi.mock('~/auth', () => ({
  getSessionCustomerAccessToken: () => getSessionCustomerAccessToken(),
}));

vi.mock('../page-data', () => ({
  getEditablePaymentMethod: (token: string) => getEditablePaymentMethod(token),
  getBillingAddressFormData: () => getBillingAddressFormData(),
}));

vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => {
    revalidateTag(...args);
  },
}));

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }));

// The translator returns the message key, so tests can assert which message was chosen.
vi.mock('next-intl/server', () => ({
  getLocale: () => Promise.resolve('en'),
  getTranslations: () => Promise.resolve((key: string) => key),
}));

vi.mock('~/lib/server-toast', () => ({
  serverToast: { success: (message: string) => toastSuccess(message) },
}));

vi.mock('~/i18n/navigation-server', () => ({
  redirect: (args: { href: string; locale: string }) => redirect(args),
}));

const { updateBillingAddress } = await import('./update-billing-address');

const text = (name: string, required = false): Field => ({
  type: 'text',
  name,
  label: name,
  required,
});

const fields: Field[] = [
  text('firstName', true),
  text('lastName', true),
  text('company'),
  text('phone'),
  text('address1', true),
  text('address2'),
  text('city', true),
  text('stateOrProvince'),
  text('postalCode'),
  text('countryCode', true),
];

const savedAddress = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  company: null,
  address1: '1 Main St',
  address2: null,
  city: 'Austin',
  stateOrProvince: 'Texas',
  stateOrProvinceCode: 'TX',
  postalCode: '78701',
  countryCode: 'US',
  phone: null,
};

const submitted = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  address1: '2 Side St',
  city: 'Austin',
  stateOrProvince: 'Texas',
  postalCode: '78702',
  countryCode: 'US',
};

function formData(values: Record<string, string>) {
  const data = new FormData();

  Object.entries(values).forEach(([name, value]) => {
    data.set(name, value);
  });

  return data;
}

const run = (values: Record<string, string> = submitted) =>
  updateBillingAddress('token-1', { fields }, { lastResult: null }, formData(values));

const success = { data: { customer: { updateStoredPaymentInstrument: { errors: [] } } } };

const sentAddress = () => fetch.mock.calls[0]?.[0].variables?.input.billingAddress;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  fetch.mockReset();
  revalidateTag.mockReset();
  toastSuccess.mockReset();
  redirect.mockReset();
  getSessionCustomerAccessToken.mockReset().mockResolvedValue('customer-access-token');
  getEditablePaymentMethod
    .mockReset()
    .mockResolvedValue({ instrument: { details: { billingAddress: savedAddress } } });
  getBillingAddressFormData.mockReset().mockResolvedValue({
    countries: [
      { code: 'US', statesOrProvinces: [{ name: 'Texas', abbreviation: 'TX' }] },
      { code: 'HK', statesOrProvinces: [] },
    ],
  });
});

describe('updateBillingAddress', () => {
  it('saves the address, queues a success message and returns to the list', async () => {
    fetch.mockResolvedValueOnce(success);

    await run();

    expect(fetch.mock.calls[0]?.[0]).toMatchObject({
      variables: { input: { token: 'token-1' } },
      customerAccessToken: 'customer-access-token',
    });
    expect(sentAddress()).toMatchObject({
      firstName: 'Ada',
      lastName: 'Lovelace',
      address1: '2 Side St',
      address2: null,
      city: 'Austin',
      postalCode: '78702',
      countryCode: 'US',
    });
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith('Edit.success');
    expect(redirect).toHaveBeenCalledWith({ href: '/account/payment-methods', locale: 'en' });
  });

  it('sends back the saved email, which the form does not show', async () => {
    fetch.mockResolvedValueOnce(success);

    await run();

    expect(sentAddress()).toMatchObject({ email: 'ada@example.com' });
  });

  it('saves a state typed as an abbreviation under the name the API expects', async () => {
    fetch.mockResolvedValueOnce(success);

    await run({ ...submitted, stateOrProvince: 'tx' });

    expect(sentAddress()).toMatchObject({ stateOrProvince: 'Texas', stateOrProvinceCode: 'TX' });
  });

  it('reports a state the country does not have on the field, without calling the API', async () => {
    const { lastResult } = await run({ ...submitted, stateOrProvince: 'Ontario' });

    expect(lastResult?.error).toEqual({ stateOrProvince: ['Errors.invalidState'] });
    expect(fetch).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('sends the state as typed for a country without a list of states', async () => {
    fetch.mockResolvedValueOnce(success);

    await run({ ...submitted, stateOrProvince: 'Kowloon', countryCode: 'HK' });

    expect(sentAddress()).toMatchObject({
      stateOrProvince: 'Kowloon',
      stateOrProvinceCode: null,
      countryCode: 'HK',
    });
  });

  it('reports a missing required field without calling the API', async () => {
    const { lastResult } = await run({ ...submitted, address1: '' });

    expect(lastResult?.status).toBe('error');
    expect(lastResult?.error).toHaveProperty('address1');
    expect(fetch).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('fails without calling the API when the shopper is signed out', async () => {
    getSessionCustomerAccessToken.mockResolvedValueOnce(undefined);

    const { lastResult } = await run();

    expect(lastResult).toMatchObject({ status: 'error', error: { '': ['Errors.unauthorized'] } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails without calling the API when the payment method cannot be edited', async () => {
    getEditablePaymentMethod.mockResolvedValueOnce(undefined);

    const { lastResult } = await run();

    expect(lastResult).toMatchObject({ status: 'error', error: { '': ['Errors.updateFailed'] } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns the API's error message and stays on the form", async () => {
    fetch.mockResolvedValueOnce({
      data: {
        customer: {
          updateStoredPaymentInstrument: { errors: [{ message: 'Invalid postal code' }] },
        },
      },
    });

    const { lastResult } = await run();

    expect(lastResult).toMatchObject({ status: 'error', error: { '': ['Invalid postal code'] } });
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('fails when the store has updating turned off and the API returns null', async () => {
    fetch.mockResolvedValueOnce({ data: { customer: { updateStoredPaymentInstrument: null } } });

    const { lastResult } = await run();

    expect(lastResult).toMatchObject({ status: 'error', error: { '': ['Errors.updateFailed'] } });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("returns a thrown API error's message", async () => {
    fetch.mockRejectedValueOnce(
      new BigCommerceGQLError([{ message: 'The API is unavailable', path: [], locations: [] }]),
    );

    const { lastResult } = await run();

    expect(lastResult).toMatchObject({
      status: 'error',
      error: { '': ['The API is unavailable'] },
    });
  });
});
