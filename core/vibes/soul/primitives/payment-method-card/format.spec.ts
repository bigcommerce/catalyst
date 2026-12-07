import { describe, expect, it } from 'vitest';

import {
  formatAccountNumberEnding,
  formatCardBrand,
  formatCardExpiry,
  isCardExpired,
} from './format';

describe('formatCardBrand', () => {
  it.each([
    ['VISA', 'Visa'],
    ['MASTERCARD', 'Mastercard'],
    ['AMERICAN_EXPRESS', 'American Express'],
    ['american express', 'American Express'],
    ['amex', 'American Express'],
    ['JCB', 'JCB'],
    ['CUP', 'UnionPay'],
    ['MAESTRO_NO_LUHN', 'Maestro'],
  ])('maps the known brand %s to %s', (brand, expected) => {
    expect(formatCardBrand(brand)).toBe(expected);
  });

  it('title-cases a brand it does not know', () => {
    expect(formatCardBrand('CARTES_BANCAIRES')).toBe('Cartes Bancaires');
    expect(formatCardBrand('elo')).toBe('Elo');
  });

  it('returns null when the API could not identify the brand', () => {
    expect(formatCardBrand('UNKNOWN')).toBeNull();
    expect(formatCardBrand('')).toBeNull();
  });
});

describe('formatCardExpiry', () => {
  it('pads the month and shortens the year', () => {
    expect(formatCardExpiry({ month: 4, year: 2027 })).toBe('04/27');
    expect(formatCardExpiry({ month: 12, year: 2030 })).toBe('12/30');
  });
});

describe('formatAccountNumberEnding', () => {
  it('keeps bare trailing characters as they are', () => {
    expect(formatAccountNumberEnding('56789')).toBe('56789');
  });

  it('strips a mask the API already applied', () => {
    expect(formatAccountNumberEnding('****6789')).toBe('6789');
    expect(formatAccountNumberEnding('•••• 6789')).toBe('6789');
    expect(formatAccountNumberEnding('XXXX-6789')).toBe('6789');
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
