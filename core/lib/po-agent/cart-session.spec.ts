import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getCartSession, setCartSession } from './cart-session';

const getCartId = vi.fn<(channelId?: string) => Promise<string | undefined>>();
const setCartId = vi.fn<(cartId: string, channelId?: string) => Promise<void>>();

vi.mock('~/lib/cart', () => ({
  getCartId: (channelId?: string) => getCartId(channelId),
  setCartId: (cartId: string, channelId?: string) => setCartId(cartId, channelId),
}));

vi.mock('~/channels.config', () => ({ getChannelIdFromLocale: () => '3' }));

const CART_ID = '0b4f0a3e-8a5e-4b5a-9a51-2f6a1f0c9d11';
const ORIGIN = 'https://storefront.example.com';

const post = (body: string, headers: Record<string, string> = {}) =>
  new NextRequest(`${ORIGIN}/api/po-agent/cart`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
    body,
  });

describe('PO agent cart session', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setCartId.mockResolvedValue(undefined);
  });

  it("answers the buyer's cart id of the channel, never cached", async () => {
    getCartId.mockResolvedValue(CART_ID);

    const response = await getCartSession();

    expect(getCartId).toHaveBeenCalledWith('3');
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ cartId: CART_ID });
  });

  it('answers null when the buyer has no cart', async () => {
    getCartId.mockResolvedValue(undefined);

    await expect((await getCartSession()).json()).resolves.toEqual({ cartId: null });
  });

  it('stores the cart the widget created for the channel', async () => {
    const response = await setCartSession(post(JSON.stringify({ cartId: CART_ID })));

    expect(response.status).toBe(204);
    expect(setCartId).toHaveBeenCalledWith(CART_ID, '3');
  });

  it.each<Record<string, string>>([
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'https://evil.example.com' },
  ])('refuses a cross-site request (%o)', async (headers) => {
    const response = await setCartSession(post(JSON.stringify({ cartId: CART_ID }), headers));

    expect(response.status).toBe(403);
    expect(setCartId).not.toHaveBeenCalled();
  });

  it.each([
    ['a body that is not JSON', 'nope'],
    ['an id that is not a cart id', JSON.stringify({ cartId: '../checkout' })],
  ])('refuses %s', async (_, body) => {
    const response = await setCartSession(post(body));

    expect(response.status).toBe(400);
    expect(setCartId).not.toHaveBeenCalled();
  });
});
