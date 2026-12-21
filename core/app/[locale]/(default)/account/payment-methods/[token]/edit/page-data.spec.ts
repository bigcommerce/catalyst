import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FetchConfig {
  variables?: { first?: number; after?: string | null };
}

const fetch = vi.fn<(config: FetchConfig) => Promise<unknown>>();
const getSavedPaymentMethodActions = vi.fn();

vi.mock('~/client', () => ({
  client: { fetch: (config: FetchConfig) => fetch(config) },
}));

vi.mock('~/auth', () => ({
  getSessionCustomerAccessToken: () => Promise.resolve('customer-access-token'),
}));

vi.mock('../../page-data', () => ({
  getSavedPaymentMethodActions: () => Promise.resolve(getSavedPaymentMethodActions()),
}));

const { getEditablePaymentMethod } = await import('./page-data');

const card = (token: string, paymentMethodId = 'provider.card') => ({
  token,
  paymentMethodId,
  details: {
    __typename: 'StoredCard',
    brand: 'VISA',
    last4: '1111',
    expires: { month: 12, year: 2030 },
    billingAddress: null,
  },
});

const paypal = (token: string) => ({
  token,
  paymentMethodId: 'provider.paypal',
  details: { __typename: 'StoredPaypalAccount', email: 'shopper@example.com' },
});

const page = (nodes: unknown[], endCursor: string | null = null) => ({
  data: {
    customer: {
      storedPaymentInstruments: {
        pageInfo: { hasNextPage: endCursor !== null, endCursor },
        defaultStoredPaymentInstrumentToken: 'token-default',
        edges: nodes.map((node) => ({ node })),
      },
    },
  },
});

const actions = (canEdit: boolean) =>
  new Map(
    ['provider.card', 'provider.paypal'].map((id) => [
      id,
      { canEdit, canSetDefault: canEdit, canDelete: true },
    ]),
  );

describe('getEditablePaymentMethod', () => {
  beforeEach(() => {
    fetch.mockReset();
    getSavedPaymentMethodActions.mockReset().mockReturnValue(actions(true));
  });

  it('returns a saved card along with the default token', async () => {
    fetch.mockResolvedValueOnce(page([card('token-1')]));

    const result = await getEditablePaymentMethod('token-1');

    expect(result?.instrument.token).toBe('token-1');
    expect(result?.defaultToken).toBe('token-default');
  });

  it('keeps reading pages until it finds the payment method', async () => {
    fetch
      .mockResolvedValueOnce(page([card('token-1')], 'cursor-1'))
      .mockResolvedValueOnce(page([card('token-2')]));

    const result = await getEditablePaymentMethod('token-2');

    expect(result?.instrument.token).toBe('token-2');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]?.[0].variables?.after).toBe('cursor-1');
  });

  it('returns nothing when the shopper has no such payment method', async () => {
    fetch.mockResolvedValueOnce(page([card('token-1')]));

    expect(await getEditablePaymentMethod('someone-elses-token')).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('returns nothing when the payment method does not support editing', async () => {
    getSavedPaymentMethodActions.mockReturnValue(actions(false));
    fetch.mockResolvedValueOnce(page([card('token-1')]));

    expect(await getEditablePaymentMethod('token-1')).toBeUndefined();
  });

  it('returns nothing for a payment method the store no longer offers', async () => {
    fetch.mockResolvedValueOnce(page([card('token-1', 'provider.removed')]));

    expect(await getEditablePaymentMethod('token-1')).toBeUndefined();
  });

  it('returns nothing for a payment method that is not a card', async () => {
    fetch.mockResolvedValueOnce(page([paypal('token-1')]));

    expect(await getEditablePaymentMethod('token-1')).toBeUndefined();
  });

  it('returns nothing when the shopper is signed out', async () => {
    fetch.mockResolvedValueOnce({ data: { customer: null } });

    expect(await getEditablePaymentMethod('token-1')).toBeUndefined();
  });
});
