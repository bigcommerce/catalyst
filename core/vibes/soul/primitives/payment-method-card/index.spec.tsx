import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CardPaymentMethod, PaymentMethodCard, PaymentMethodCardProps } from '.';

const now = new Date('2026-12-07T12:00:00Z');

const card: CardPaymentMethod = {
  type: 'card',
  brand: 'VISA',
  last4: '4242',
  expiryMonth: 4,
  expiryYear: 2027,
};

function render(props: PaymentMethodCardProps) {
  return renderToStaticMarkup(<PaymentMethodCard now={now} {...props} />);
}

// The markup with tags removed and whitespace collapsed.
function text(html: string) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('PaymentMethodCard', () => {
  describe('card variant', () => {
    it('shows the brand, the last four digits and the expiry', () => {
      const output = text(render({ paymentMethod: card }));

      expect(output).toContain('Visa •••• ending in 4242');
      expect(output).toContain('Expires 04/27');
    });

    it('shows the cardholder name and a short billing address when present', () => {
      const output = text(
        render({
          paymentMethod: {
            ...card,
            billingAddress: {
              firstName: 'Ada',
              lastName: 'Lovelace',
              address1: '1 Main St',
              address2: 'Suite 2',
              city: 'Austin',
              stateOrProvince: 'Texas',
              postalCode: '78701',
              countryCode: 'US',
            },
          },
        }),
      );

      expect(output).toContain('Ada Lovelace');
      expect(output).toContain('1 Main St, Austin, Texas 78701, US');
    });

    it('leaves out the name and address when there is no billing address', () => {
      const html = render({ paymentMethod: { ...card, billingAddress: null } });

      expect(html.match(/<p[ >]/g)).toHaveLength(2);
    });

    it('copes with a billing address that has only the required fields', () => {
      const output = text(
        render({
          paymentMethod: {
            ...card,
            billingAddress: { firstName: 'Ada', address1: '1 Main St', city: 'Austin' },
          },
        }),
      );

      expect(output).toContain('Ada 1 Main St, Austin');
    });

    it('falls back to a text label and a generic icon for an unknown brand', () => {
      const html = render({ paymentMethod: { ...card, brand: 'CARTE_BANCAIRE' } });

      expect(text(html)).toContain('Carte Bancaire •••• ending in 4242');
      expect(html).toContain('lucide-credit-card');
    });

    it('hides the logo from screen readers, since the brand is printed as text', () => {
      const html = render({ paymentMethod: card });

      expect(html).not.toContain('aria-label="Visa"');
      expect(html).not.toContain('role="img"');
    });
  });

  describe('PayPal variant', () => {
    it('shows the account email and no expiry', () => {
      const html = render({ paymentMethod: { type: 'paypal', email: 'ada@example.com' } });
      const output = text(html);

      expect(output).toContain('PayPal');
      expect(output).toContain('ada@example.com');
      expect(output).not.toContain('Expires');
      expect(html).toContain('data-payment-method-type="paypal"');
    });
  });

  describe('bank variant', () => {
    it('shows the issuer and the masked account number', () => {
      const output = text(
        render({
          paymentMethod: { type: 'bank', issuer: 'Chase', maskedAccountNumber: '••••6789' },
        }),
      );

      expect(output).toContain('Chase');
      expect(output).toContain('••••6789');
      expect(output).not.toContain('Expires');
    });

    it('uses the bank account label when the issuer is empty', () => {
      const output = text(
        render({
          paymentMethod: { type: 'bank', issuer: '', maskedAccountNumber: '••••6789' },
          bankAccountLabel: 'Bank account',
        }),
      );

      expect(output).toContain('Bank account');
    });
  });

  describe('default badge', () => {
    it('shows the badge only for the default method', () => {
      expect(text(render({ paymentMethod: card, isDefault: true }))).toContain('Default');
      expect(text(render({ paymentMethod: card }))).not.toContain('Default');
    });
  });

  describe('expired state', () => {
    const expired = { ...card, expiryMonth: 11, expiryYear: 2026 };

    it('marks a card whose expiry month has passed', () => {
      const html = render({ paymentMethod: expired });

      expect(text(html)).toContain('Expired');
      expect(html).toContain('data-expired');
    });

    it('does not mark a card that expires this month', () => {
      const html = render({ paymentMethod: { ...card, expiryMonth: 12, expiryYear: 2026 } });

      expect(text(html)).not.toContain('Expired');
      expect(html).not.toContain('data-expired');
    });

    it('can show the default and expired badges together', () => {
      const output = text(render({ paymentMethod: expired, isDefault: true }));

      expect(output).toContain('Default');
      expect(output).toContain('Expired');
    });

    it('never marks a PayPal or bank method as expired', () => {
      const html = render({ paymentMethod: { type: 'paypal', email: 'ada@example.com' } });

      expect(html).not.toContain('data-expired');
    });
  });

  describe('action slots', () => {
    const actions = {
      editAction: <a href="/edit">Edit</a>,
      deleteAction: <button type="button">Delete</button>,
      setDefaultAction: <button type="button">Set as default</button>,
    };

    it('renders every slot it is given', () => {
      const output = text(render({ paymentMethod: card, ...actions }));

      expect(output).toContain('Edit');
      expect(output).toContain('Delete');
      expect(output).toContain('Set as default');
    });

    it('renders only the slots it is given', () => {
      const output = text(render({ paymentMethod: card, deleteAction: actions.deleteAction }));

      expect(output).toContain('Delete');
      expect(output).not.toContain('Edit');
      expect(output).not.toContain('Set as default');
    });

    it('hides the set-default slot on the default method', () => {
      const output = text(render({ paymentMethod: card, isDefault: true, ...actions }));

      expect(output).toContain('Edit');
      expect(output).not.toContain('Set as default');
    });

    it('renders no action row when there are no actions', () => {
      const withActions = render({ paymentMethod: card, ...actions });
      const withoutActions = render({ paymentMethod: card });
      const onlyHiddenAction = render({
        paymentMethod: card,
        isDefault: true,
        setDefaultAction: actions.setDefaultAction,
      });

      expect(withActions).toContain('flex-wrap gap-1');
      expect(withoutActions).not.toContain('flex-wrap gap-1');
      expect(onlyHiddenAction).not.toContain('flex-wrap gap-1');
    });
  });

  describe('labels', () => {
    it('takes every label as a prop', () => {
      const output = text(
        render({
          paymentMethod: { ...card, expiryMonth: 1, expiryYear: 2020 },
          isDefault: true,
          defaultLabel: 'Par défaut',
          expiredLabel: 'Expirée',
          expiresLabel: 'Expire le',
          endingInLabel: 'se terminant par',
        }),
      );

      expect(output).toContain('Par défaut');
      expect(output).toContain('Expirée');
      expect(output).toContain('Expire le 01/20');
      expect(output).toContain('se terminant par 4242');
      expect(output).not.toContain('Default');
    });

    it('takes the PayPal label as a prop', () => {
      const output = text(
        render({
          paymentMethod: { type: 'paypal', email: 'ada@example.com' },
          paypalLabel: 'Compte PayPal',
        }),
      );

      expect(output).toContain('Compte PayPal');
    });
  });
});
