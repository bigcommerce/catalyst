import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { getChannelIdFromLocale } from '~/channels.config';
import { getCartId, setCartId } from '~/lib/cart';

import { isCrossSiteRequest } from './same-origin';

const bodySchema = z.object({ cartId: z.string().uuid() });

// The channel the `/po-agent/graphql` relay makes the widget's cart in: route handlers and the proxy
// have no request locale.
const channelId = () => getChannelIdFromLocale();

/**
 * The buyer's cart id, for the PO agent widget: the session holds it where the browser cannot read it.
 *
 * @returns {Promise<NextResponse>} `{ cartId }`, null when the buyer has no cart.
 */
export async function getCartSession() {
  const cartId = await getCartId(channelId());

  return NextResponse.json(
    { cartId: cartId ?? null },
    { headers: { 'cache-control': 'no-store' } },
  );
}

/**
 * Makes the cart the widget created the buyer's cart, so the cart page shows it.
 *
 * @param {NextRequest} request - A same-origin POST of `{ cartId }`.
 * @returns {Promise<NextResponse>} 204 once stored, 403 from another site, 400 for any other body.
 */
export async function setCartSession(request: NextRequest) {
  if (isCrossSiteRequest(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = bodySchema.safeParse(await request.json().catch(() => null));

  if (!body.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 });
  }

  await setCartId(body.data.cartId, channelId());

  return new NextResponse(null, { status: 204 });
}
