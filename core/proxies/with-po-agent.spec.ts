import { NextFetchEvent } from 'next/dist/server/web/spec-extension/fetch-event';
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { withPoAgent } from './with-po-agent';

const getPoAutomationStatus = vi.fn<() => Promise<boolean>>();
const authHandler = vi.fn();

vi.mock('~/lib/po-automation/status', () => ({
  getPoAutomationStatus: () => getPoAutomationStatus(),
}));

vi.mock('~/auth', () => ({
  auth: (handler: unknown) => {
    authHandler(handler);

    return () => new Response('intercepted', { status: 200 });
  },
}));

const next = vi.fn(() => NextResponse.next());
const proxy = withPoAgent(next);
const event = new NextFetchEvent({
  request: new NextRequest('https://storefront.example.com/'),
  page: '',
  context: undefined,
});

beforeEach(() => {
  next.mockClear();
  authHandler.mockClear();
  getPoAutomationStatus.mockReset();
});

describe('withPoAgent', () => {
  it.each(['/po-agent/agui/', '/graphql/'])('passes %s through when disabled', async (path) => {
    getPoAutomationStatus.mockResolvedValue(false);

    await proxy(new NextRequest(`https://storefront.example.com${path}`), event);

    expect(next).toHaveBeenCalledTimes(1);
    expect(authHandler).not.toHaveBeenCalled();
  });

  it('does not ask for the status on unrelated paths', async () => {
    await proxy(new NextRequest('https://storefront.example.com/cart/'), event);

    expect(next).toHaveBeenCalledTimes(1);
    expect(getPoAutomationStatus).not.toHaveBeenCalled();
  });

  it('intercepts the agent path when enabled', async () => {
    getPoAutomationStatus.mockResolvedValue(true);
    vi.stubEnv('BIGCOMMERCE_STORE_HASH', 'abc123');
    vi.stubEnv('BIGCOMMERCE_CHANNEL_ID', '7');

    const response = await proxy(
      new NextRequest('https://storefront.example.com/po-agent/agui/'),
      event,
    );

    expect(next).not.toHaveBeenCalled();
    expect(authHandler).toHaveBeenCalledTimes(1);
    expect(response instanceof Response ? await response.text() : null).toBe('intercepted');
    vi.unstubAllEnvs();
  });
});
