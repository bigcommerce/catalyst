import Script from 'next/script';
import { z } from 'zod';

import { getChannelIdFromLocale } from '~/channels.config';
import { getPoAgentStatus } from '~/lib/po-agent/status';

const ManifestSchema = z.object({
  js: z.array(z.string().min(1)).min(1),
  integrity: z.record(z.string(), z.string()).default({}),
});

// A new widget deploy reaches the storefront within this time.
const MANIFEST_REVALIDATE_SECONDS = 60;

// The widget does not mount without a Storefront API token. It gets this placeholder instead: the
// proxy ignores the browser's Authorization header and makes the GraphQL call with its own token.
const TOKEN_PLACEHOLDER = 'catalyst-server-proxy';

interface Props {
  readonly locale: string;
}

// The entry bundle of the latest widget build and its SRI hash, or null when the manifest cannot be read.
async function latestBundle(manifestUrl: string) {
  try {
    const response = await fetch(manifestUrl, {
      next: { revalidate: MANIFEST_REVALIDATE_SECONDS },
    });

    if (!response.ok) {
      throw new Error(`status ${response.status}`);
    }

    const manifest = ManifestSchema.parse(await response.json());
    const entry = manifest.js[0] ?? '';

    return { src: new URL(entry, manifestUrl).toString(), integrity: manifest.integrity[entry] };
  } catch (error) {
    // The page renders without the widget.
    // eslint-disable-next-line no-console
    console.error('PO agent widget manifest unavailable', error);

    return null;
  }
}

/**
 * Loads the PO agent widget (store-b2b-agent-widget) as a floating panel on every page, from the
 * latest build in its manifest.json. The widget reads its config from the data-* attributes of the
 * script. Its chat and GraphQL calls go to /po-agent on this origin, where `withPoAgent` adds the
 * buyer's customer access token on the server. It fills the cart through that GraphQL and hands the
 * cart it created to /api/po-agent/cart, so the cart page shows it.
 *
 * @param {Props} props - The page locale, which picks the channel and the widget's language.
 * @returns {Promise<JSX.Element | null>} The widget script, or nothing while `PO_AGENT_MANIFEST_URL` is unset, PO Automation is off for the channel, or the manifest cannot be read.
 */
export async function PoAgentWidget({ locale }: Props) {
  const manifestUrl = process.env.PO_AGENT_MANIFEST_URL;
  const bundle = manifestUrl && (await getPoAgentStatus()) ? await latestBundle(manifestUrl) : null;

  if (!bundle) {
    return null;
  }

  return (
    <Script
      crossOrigin={bundle.integrity ? 'anonymous' : undefined}
      data-cart-session-url="/api/po-agent/cart"
      data-cart-url="/cart"
      data-channel-id={getChannelIdFromLocale(locale)}
      data-chat-url="/po-agent/agui/"
      data-graphql-url="/po-agent/graphql/"
      data-locale={locale}
      data-sign-in-url="/login/"
      data-storefront-token={TOKEN_PLACEHOLDER}
      id="po-agent-widget"
      integrity={bundle.integrity}
      src={bundle.src}
      strategy="afterInteractive"
    />
  );
}
