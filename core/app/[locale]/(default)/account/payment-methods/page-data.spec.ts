import { BigCommerceGQLError } from '@bigcommerce/catalyst-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FetchConfig {
  variables?: Record<string, unknown>;
  customerAccessToken?: string;
}

const fetch = vi.fn<(config: FetchConfig) => Promise<unknown>>();

vi.mock('~/client', () => ({
  client: { fetch: (config: FetchConfig) => fetch(config) },
}));

vi.mock('~/auth', () => ({
  getSessionCustomerAccessToken: () => Promise.resolve('customer-access-token'),
}));

const { getStoredPaymentInstruments } = await import('./page-data');

const pageInfo = { hasNextPage: true, hasPreviousPage: false, startCursor: 'a', endCursor: 'b' };
const instrument = {
  token: 'token-1',
  paymentMethodId: 'provider.card',
  details: { __typename: 'StoredPaypalAccount', email: 'shopper@example.com' },
};

const firstPage = {
  data: {
    customer: {
      storedPaymentInstruments: {
        pageInfo,
        defaultStoredPaymentInstrumentToken: 'token-1',
        edges: [{ node: instrument }],
      },
    },
  },
};

function gqlError(code: string) {
  return new BigCommerceGQLError([
    {
      message: 'Cursor not found in the result set',
      path: ['customer', 'storedPaymentInstruments'],
      locations: [{ line: 3, column: 5 }],
      // The client only types the customer access token codes.
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
      extensions: { code } as never,
    },
  ]);
}

describe('getStoredPaymentInstruments', () => {
  beforeEach(() => {
    fetch.mockReset();
  });

  it('requests the page after a cursor', async () => {
    fetch.mockResolvedValueOnce(firstPage);

    const result = await getStoredPaymentInstruments('cursor-1');

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toMatchObject({
      variables: { first: 10, after: 'cursor-1' },
      customerAccessToken: 'customer-access-token',
    });
    expect(result).toEqual({ pageInfo, defaultToken: 'token-1', instruments: [instrument] });
  });

  it('requests the page before a cursor', async () => {
    fetch.mockResolvedValueOnce(firstPage);

    await getStoredPaymentInstruments(undefined, 'cursor-2');

    expect(fetch.mock.calls[0]?.[0]).toMatchObject({ variables: { last: 10, before: 'cursor-2' } });
  });

  it('falls back to the first page when the cursor is invalid', async () => {
    fetch.mockRejectedValueOnce(gqlError('INVALID_CURSOR')).mockResolvedValueOnce(firstPage);

    const result = await getStoredPaymentInstruments('stale-cursor');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]?.[0]).toMatchObject({ variables: { first: 10 } });
    expect(fetch.mock.calls[1]?.[0].variables).not.toHaveProperty('after');
    expect(result?.instruments).toEqual([instrument]);
  });

  it('rethrows any other error', async () => {
    fetch.mockRejectedValueOnce(gqlError('SOMETHING_ELSE'));

    await expect(getStoredPaymentInstruments('cursor-1')).rejects.toBeInstanceOf(
      BigCommerceGQLError,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('returns undefined when there is no customer', async () => {
    fetch.mockResolvedValueOnce({ data: { customer: null } });

    await expect(getStoredPaymentInstruments()).resolves.toBeUndefined();
  });
});
