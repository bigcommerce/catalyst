import { BigCommerceGQLError } from '@bigcommerce/catalyst-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FetchConfig {
  variables?: Record<string, unknown>;
  customerAccessToken?: string;
}

const fetch = vi.fn<(config: FetchConfig) => Promise<unknown>>();
const getSessionCustomerAccessToken = vi.fn<() => Promise<string | undefined>>();
const revalidateTag = vi.fn();
const toastSuccess = vi.fn<(message: string) => Promise<void>>();

vi.mock('~/client', () => ({
  client: { fetch: (config: FetchConfig) => fetch(config) },
}));

vi.mock('~/auth', () => ({
  getSessionCustomerAccessToken: () => getSessionCustomerAccessToken(),
}));

vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => {
    revalidateTag(...args);
  },
}));

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }));

// The translator returns the message key, so tests can assert which message was chosen.
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));

vi.mock('~/lib/server-toast', () => ({
  serverToast: { success: (message: string) => toastSuccess(message) },
}));

const { deletePaymentMethod } = await import('./delete-payment-method');
const { setDefaultPaymentMethod } = await import('./set-default-payment-method');

function formData(token?: string) {
  const data = new FormData();

  if (token !== undefined) {
    data.set('token', token);
  }

  return data;
}

const apiError = new BigCommerceGQLError([
  { message: 'The API is unavailable', path: [], locations: [] },
]);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  fetch.mockReset();
  revalidateTag.mockReset();
  toastSuccess.mockReset();
  getSessionCustomerAccessToken.mockReset().mockResolvedValue('customer-access-token');
});

describe('deletePaymentMethod', () => {
  const run = (token?: string) => deletePaymentMethod({ lastResult: null }, formData(token));

  it('deletes the payment method, reloads the list and queues a success message', async () => {
    fetch.mockResolvedValueOnce({
      data: { customer: { deleteStoredPaymentInstrument: { errors: [] } } },
    });

    const { lastResult } = await run('token-1');

    expect(fetch.mock.calls[0]?.[0]).toMatchObject({
      variables: { input: { token: 'token-1' } },
      customerAccessToken: 'customer-access-token',
    });
    expect(lastResult?.status).toBe('success');
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith('deleteSuccess');
  });

  it("returns the API's error message", async () => {
    fetch.mockResolvedValueOnce({
      data: {
        customer: {
          deleteStoredPaymentInstrument: { errors: [{ message: 'Instrument not found' }] },
        },
      },
    });

    const { lastResult } = await run('token-1');

    expect(lastResult).toMatchObject({ status: 'error', error: { '': ['Instrument not found'] } });
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('fails when the store has deleting turned off and the API returns null', async () => {
    fetch.mockResolvedValueOnce({ data: { customer: { deleteStoredPaymentInstrument: null } } });

    const { lastResult } = await run('token-1');

    expect(lastResult).toMatchObject({ status: 'error', error: { '': ['Errors.deleteFailed'] } });
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('fails without calling the API when the shopper is signed out', async () => {
    getSessionCustomerAccessToken.mockResolvedValueOnce(undefined);

    const { lastResult } = await run('token-1');

    expect(lastResult).toMatchObject({ status: 'error', error: { '': ['Errors.unauthorized'] } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails without calling the API when the token is missing', async () => {
    const { lastResult } = await run();

    expect(lastResult?.status).toBe('error');
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns a thrown API error's message", async () => {
    fetch.mockRejectedValueOnce(apiError);

    const { lastResult } = await run('token-1');

    expect(lastResult).toMatchObject({
      status: 'error',
      error: { '': ['The API is unavailable'] },
    });
  });
});

describe('setDefaultPaymentMethod', () => {
  const run = (token?: string) => setDefaultPaymentMethod({}, formData(token));

  it('makes the payment method the default, reloads the list and queues a success message', async () => {
    fetch.mockResolvedValueOnce({
      data: { customer: { updateStoredPaymentInstrument: { errors: [] } } },
    });

    const state = await run('token-1');

    expect(fetch.mock.calls[0]?.[0]).toMatchObject({
      variables: { input: { token: 'token-1', setAsDefault: true } },
      customerAccessToken: 'customer-access-token',
    });
    expect(state.error).toBeUndefined();
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith('setDefaultSuccess');
  });

  it("returns the API's error message", async () => {
    fetch.mockResolvedValueOnce({
      data: {
        customer: {
          updateStoredPaymentInstrument: { errors: [{ message: 'Instrument not found' }] },
        },
      },
    });

    const state = await run('token-1');

    expect(state.error?.message).toBe('Instrument not found');
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('fails when the store has updating turned off and the API returns null', async () => {
    fetch.mockResolvedValueOnce({ data: { customer: { updateStoredPaymentInstrument: null } } });

    const state = await run('token-1');

    expect(state.error?.message).toBe('Errors.setDefaultFailed');
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('fails without calling the API when the shopper is signed out', async () => {
    getSessionCustomerAccessToken.mockResolvedValueOnce(undefined);

    const state = await run('token-1');

    expect(state.error?.message).toBe('Errors.unauthorized');
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns a thrown API error's message", async () => {
    fetch.mockRejectedValueOnce(apiError);

    const state = await run('token-1');

    expect(state.error?.message).toBe('The API is unavailable');
  });
});
