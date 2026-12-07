import { describe, expect, it } from 'vitest';

import { formatCardBrand, formatCardExpiry, isCardExpired } from './format';

describe('formatCardBrand', () => {
  it.each([
    ['VISA', 'Visa'],
    ['MASTERCARD', 'Mastercard'],
    ['AMERICAN_EXPRESS', 'American Express'],
    ['american express', 'American Express'],
    ['amex', 'American Express'],
    ['JCB', 'JCB'],
  ])('maps the known brand %s to %s', (brand, expected) => {
    expect(formatCardBrand(brand)).toBe(expected);
  });

  it('title-cases a brand it does not know', () => {
    expect(formatCardBrand('CARTE_BANCAIRE')).toBe('Carte Bancaire');
    expect(formatCardBrand('elo')).toBe('Elo');
  });
});

describe('formatCardExpiry', () => {
  it('pads the month and shortens the year', () => {
    expect(formatCardExpiry({ month: 4, year: 2027 })).toBe('04/27');
    expect(formatCardExpiry({ month: 12, year: 2030 })).toBe('12/30');
  });
});

describe('isCardExpired', () => {
  const now = new Date('2026-12-07T12:00:00Z');

  it('treats a card as valid through the end of its expiry month', () => {
    expect(isCardExpired({ month: 12, year: 2026 }, now)).toBe(false);
  });

  it('expires a card once its expiry month has passed', () => {
    expect(isCardExpired({ month: 11, year: 2026 }, now)).toBe(true);
    expect(isCardExpired({ month: 12, year: 2025 }, now)).toBe(true);
  });

  it('keeps a card with a later expiry valid', () => {
    expect(isCardExpired({ month: 1, year: 2027 }, now)).toBe(false);
  });
});
