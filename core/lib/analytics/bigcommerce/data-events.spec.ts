import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sendProductViewedEvent, sendVisitStartedEvent } from './data-events';

const clientFetch = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock('~/client', () => ({
  client: { fetch: (...args: unknown[]) => clientFetch(...args) },
}));

const event = {
  initiator: { visitId: 'visit-id', visitorId: 'visitor-id' },
  request: { url: 'https://storefront.example.com/fr/', refererUrl: '', userAgent: 'test' },
};

describe('analytics data events', () => {
  beforeEach(() => {
    clientFetch.mockReset();
    clientFetch.mockResolvedValue({ data: {} });
  });

  it('sends a visit to the given channel', async () => {
    await sendVisitStartedEvent({ ...event, channelId: '2' });

    expect(clientFetch).toHaveBeenCalledWith(expect.objectContaining({ channelId: '2' }));
  });

  it('sends a product view to the given channel', async () => {
    await sendProductViewedEvent({ ...event, productId: 1, channelId: '2' });

    expect(clientFetch).toHaveBeenCalledWith(expect.objectContaining({ channelId: '2' }));
  });
});
