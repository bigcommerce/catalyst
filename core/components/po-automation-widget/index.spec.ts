import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PoAutomationWidget } from './index';

const { getPoAutomationStatus } = vi.hoisted(() => ({ getPoAutomationStatus: vi.fn() }));

vi.mock('~/lib/po-automation/status', () => ({ getPoAutomationStatus }));

const fetchMock = vi.fn();

beforeEach(() => {
  getPoAutomationStatus.mockResolvedValue(true);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  getPoAutomationStatus.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('PoAutomationWidget', () => {
  it.each([undefined, '', '   '])(
    'renders nothing and calls nothing when the manifest URL is %j',
    async (value) => {
      vi.stubEnv('PO_AUTOMATION_WIDGET_MANIFEST_URL', value);

      await expect(PoAutomationWidget({ locale: 'en' })).resolves.toBeNull();
      expect(getPoAutomationStatus).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('loads the manifest from the configured URL when the chat is enabled', async () => {
    vi.stubEnv('PO_AUTOMATION_WIDGET_MANIFEST_URL', 'https://widget.test/manifest.json');
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ js: ['widget.js'] })));

    const element = await PoAutomationWidget({ locale: 'en' });

    expect(fetchMock).toHaveBeenCalledWith('https://widget.test/manifest.json', expect.anything());
    expect(element).toMatchObject({ props: { src: 'https://widget.test/widget.js' } });
  });

  it('points the widget at the cart session route and the PO agent GraphQL relay', async () => {
    vi.stubEnv('PO_AUTOMATION_WIDGET_MANIFEST_URL', 'https://widget.test/manifest.json');
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ js: ['widget.js'] })));

    const element = await PoAutomationWidget({ locale: 'en' });

    expect(element).toMatchObject({
      props: {
        'data-cart-session-url': '/api/po-agent/cart/',
        'data-cart-url': '/cart/',
        'data-graphql-url': '/po-agent/graphql/',
      },
    });
    expect(element?.props).not.toHaveProperty('data-cart-via');
  });
});
