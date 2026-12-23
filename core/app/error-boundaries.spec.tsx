import { BigCommerceAPIError } from '@bigcommerce/catalyst-client';
import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import messages from '~/messages/en.json';

import DefaultError from './[locale]/(default)/error';
import LocaleError from './[locale]/error';
import GlobalError from './global-error';

vi.mock('~/app/fonts', () => ({ fonts: [] }));

// The markup with tags removed, whitespace collapsed and apostrophes unescaped.
function text(html: string) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

describe.each([
  ['app/global-error', GlobalError],
  ['app/[locale]/error', LocaleError],
  ['app/[locale]/(default)/error', DefaultError],
])('%s', (_, Boundary) => {
  const render = (error: Error) =>
    text(
      renderToStaticMarkup(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Boundary error={error} retry={vi.fn()} />
        </NextIntlClientProvider>,
      ),
    );

  it('shows the busy message when the store is rate limited', () => {
    const output = render(new BigCommerceAPIError(429));

    expect(output).toContain(messages.Error.Busy.title);
    expect(output).toContain(messages.Error.Busy.subtitle);
  });

  it('shows the server error message for other errors', () => {
    const output = render(new BigCommerceAPIError(500));

    expect(output).toContain(messages.Error.title);
    expect(output).not.toContain(messages.Error.Busy.title);
  });
});
