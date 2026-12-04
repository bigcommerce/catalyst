import { NextRequest, NextResponse } from 'next/server';

import { setCartId } from '~/lib/cart';
import { getPoAutomationStatus } from '~/lib/po-automation/status';

const hostOf = (value: string | null) => {
  if (!value) {
    return null;
  }

  try {
    return new URL(value).host;
  } catch {
    return null;
  }
};

// This GET adopts a cart id as the buyer's cart, so a link planted on another site (or in an email) could
// make a buyer adopt an attacker's cart (cart fixation). Only a navigation the widget started from one of
// our own pages is accepted: `Sec-Fetch-Site: same-origin`. `none` (typed URL, bookmark, a link opened from
// an email or chat app) is deliberately rejected: an attacker can deliver a link through exactly those
// channels and the browser reports `none` for them, so it cannot be told apart from the buyer's own
// action. The widget never needs it, because its location.assign comes from a same-origin page. Browsers
// that send no Sec-Fetch-Site are accepted only when Origin or Referer names this host.
const isSameOrigin = (request: NextRequest) => {
  const site = request.headers.get('sec-fetch-site');

  if (site) {
    return site === 'same-origin';
  }

  const host = request.headers.get('host') ?? request.nextUrl.host;
  const source = hostOf(request.headers.get('origin')) ?? hostOf(request.headers.get('referer'));

  return source !== null && source === host;
};

// Next would otherwise answer HEAD by running GET, which sets the cookie. HEAD must not change the cart.
export function HEAD() {
  return new Response(null, { status: 200 });
}

// Stores the cart the PO chat created as the buyer's cart for this channel, then opens /cart.
export async function GET(request: NextRequest) {
  if (!(await getPoAutomationStatus())) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 });
  }

  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const cartId = request.nextUrl.searchParams.get('id') ?? '';

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cartId)) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 });
  }

  await setCartId(cartId);

  return NextResponse.redirect(new URL('/cart/', request.url));
}
