import { NextRequest, NextResponse } from 'next/server';

import { setCartId } from '~/lib/cart';

// Stores the cart the PO chat created as the buyer's cart for this channel, then opens /cart.
export async function GET(request: NextRequest) {
  if (!process.env.PO_AUTOMATION_STOREFRONT_TOKEN) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 });
  }

  const cartId = request.nextUrl.searchParams.get('id') ?? '';

  if (!/^[0-9a-f-]{36}$/i.test(cartId)) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 });
  }

  await setCartId(cartId);

  return NextResponse.redirect(new URL('/cart/', request.url));
}
