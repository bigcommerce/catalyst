import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, HEAD } from './route';

const { setCartId, getPoAutomationStatus } = vi.hoisted(() => ({
  setCartId: vi.fn(),
  getPoAutomationStatus: vi.fn(),
}));

vi.mock('~/lib/cart', () => ({ setCartId }));
vi.mock('~/lib/po-automation/status', () => ({ getPoAutomationStatus }));

const CART_ID = '3f2b8c1e-0a4d-4e57-9b6a-1c2d3e4f5a6b';

const call = (headers: Record<string, string> = {}, id = CART_ID) =>
  GET(
    new NextRequest(`https://store.test/api/po-agent/cart/?id=${id}`, {
      headers: { host: 'store.test', ...headers },
    }),
  );

beforeEach(() => {
  vi.resetAllMocks();
  getPoAutomationStatus.mockResolvedValue(true);
});

describe('GET /api/po-agent/cart', () => {
  it('sets the cart and redirects to /cart/ for a same-origin navigation', async () => {
    const response = await call({ 'sec-fetch-site': 'same-origin' });

    expect(setCartId).toHaveBeenCalledWith(CART_ID);
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://store.test/cart/');
  });

  it.each(['cross-site', 'same-site', 'none'])(
    'rejects Sec-Fetch-Site: %s without a cookie',
    async (site) => {
      const response = await call({ 'sec-fetch-site': site });

      expect(response.status).toBe(403);
      expect(setCartId).not.toHaveBeenCalled();
    },
  );

  it('without Sec-Fetch-Site accepts a matching Origin or Referer host', async () => {
    expect((await call({ origin: 'https://store.test' })).status).toBe(307);
    expect((await call({ referer: 'https://store.test/products/' })).status).toBe(307);
    expect(setCartId).toHaveBeenCalledTimes(2);
  });

  it('without Sec-Fetch-Site rejects a foreign or missing Origin/Referer', async () => {
    expect((await call({ origin: 'https://evil.test' })).status).toBe(403);
    expect((await call({ referer: 'https://evil.test/' })).status).toBe(403);
    expect((await call()).status).toBe(403);
    expect(setCartId).not.toHaveBeenCalled();
  });

  it('rejects a malformed cart id', async () => {
    const response = await call({ 'sec-fetch-site': 'same-origin' }, 'not-a-uuid');

    expect(response.status).toBe(400);
    expect(setCartId).not.toHaveBeenCalled();
  });

  it('rejects a string of hyphens or a wrong-shaped id of the right length', async () => {
    const headers = { 'sec-fetch-site': 'same-origin' };

    expect((await call(headers, '-'.repeat(36))).status).toBe(400);
    expect((await call(headers, '3f2b8c1e0a4d-4e57-9b6a-1c2d3e4f5a6b-')).status).toBe(400);
    expect(setCartId).not.toHaveBeenCalled();
  });

  it('accepts an uppercase UUID', async () => {
    const response = await call({ 'sec-fetch-site': 'same-origin' }, CART_ID.toUpperCase());

    expect(response.status).toBe(307);
    expect(setCartId).toHaveBeenCalledWith(CART_ID.toUpperCase());
  });

  it('HEAD answers 200 without a body or cookie and does not touch the cart', async () => {
    const response = HEAD();

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe('');
    expect(setCartId).not.toHaveBeenCalled();
  });

  it('answers 404 when PO Automation is disabled', async () => {
    getPoAutomationStatus.mockResolvedValue(false);

    const response = await call({ 'sec-fetch-site': 'same-origin' });

    expect(response.status).toBe(404);
    expect(setCartId).not.toHaveBeenCalled();
  });
});
