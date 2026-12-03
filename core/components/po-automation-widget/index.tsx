import Script from 'next/script';
import { z } from 'zod';

const DEFAULT_MANIFEST_URL =
  'https://microapps.integration.zone/store-b2b-agent-widget/manifest.json';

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

// Loads the PO Automation widget. Renders nothing until PO_AUTOMATION_STOREFRONT_TOKEN is set.
export async function PoAutomationWidget({ locale }: { locale: string }) {
  const token = process.env.PO_AUTOMATION_STOREFRONT_TOKEN;

  if (!token) {
    return null;
  }

  const build = await loadManifest(
    process.env.PO_AUTOMATION_WIDGET_MANIFEST_URL ?? DEFAULT_MANIFEST_URL,
  );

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
      data-channel-id={process.env.BIGCOMMERCE_CHANNEL_ID}
      data-chat-url="/po-agent/agui/"
      data-graphql-url="/graphql/"
      data-locale={locale}
      data-sign-in-url="/login/"
      data-storefront-token={token}
      data-upload-via={process.env.PO_AUTOMATION_UPLOAD_VIA}
      integrity={build.integrity}
      src={build.src}
      strategy="afterInteractive"
    />
  );
}
