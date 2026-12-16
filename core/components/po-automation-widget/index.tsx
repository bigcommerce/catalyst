import Script from 'next/script';
import { z } from 'zod';

import { getManifestUrl } from '~/lib/po-automation/manifest-url';
import { getPoAutomationStatus } from '~/lib/po-automation/status';

const manifestSchema = z.object({
  js: z.array(z.string()),
  integrity: z.record(z.string(), z.string()).optional(),
});

const loadManifest = async (url: string): Promise<{ src: string; integrity?: string } | null> => {
  try {
    const response = await fetch(url, { next: { revalidate: 300 } });

    if (!response.ok) {
      return null;
    }

    const manifest = manifestSchema.parse(await response.json());
    const file = manifest.js[0];

    if (!file) {
      return null;
    }

    return { src: new URL(file, url).toString(), integrity: manifest.integrity?.[file] };
  } catch {
    return null;
  }
};

// The widget refuses to mount without a storefront token attribute, but never uses its value: a signed-in
// buyer's calls go through the proxy, which authenticates them with the server's own token.
const STOREFRONT_TOKEN_PLACEHOLDER = 'catalyst-proxy';

// Loads the PO Automation widget. Renders nothing unless the manifest URL is configured and the merchant
// enabled PO Automation for this channel in the control panel.
export async function PoAutomationWidget({ locale }: { locale: string }) {
  const manifestUrl = getManifestUrl();

  if (!manifestUrl || !(await getPoAutomationStatus())) {
    return null;
  }

  const build = await loadManifest(manifestUrl);

  if (!build) {
    return null;
  }

  // The paths carry the trailing slash Catalyst's `trailingSlash: true` redirects to, so a call is not
  // answered with a 308 first.
  // The config rides on the script tag as data attributes: the widget reads them when it starts, so it
  // cannot run before its config exists (a separate inline script can be streamed in later than the
  // widget starts, which left window.poAutomation undefined for a signed-in buyer).
  return (
    <Script
      crossOrigin="anonymous"
      data-cart-session-url="/api/po-agent/cart/"
      data-cart-url="/cart/"
      data-channel-id={process.env.BIGCOMMERCE_CHANNEL_ID}
      data-chat-url="/po-agent/agui/"
      data-graphql-url="/po-agent/graphql/"
      data-locale={locale}
      data-sign-in-url="/login/"
      data-storefront-token={STOREFRONT_TOKEN_PLACEHOLDER}
      data-upload-via={process.env.PO_AUTOMATION_UPLOAD_VIA}
      integrity={build.integrity}
      src={build.src}
      strategy="afterInteractive"
    />
  );
}
