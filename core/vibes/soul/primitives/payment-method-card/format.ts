export interface CardExpiry {
  /** 1-12 */
  month: number;
  /** Four digits, e.g. 2027 */
  year: number;
}

const brandNames: Record<string, string> = {
  AMERICAN_EXPRESS: 'American Express',
  AMEX: 'American Express',
  CUP: 'UnionPay',
  DINERS: 'Diners Club',
  DINERS_CLUB: 'Diners Club',
  DISCOVER: 'Discover',
  JCB: 'JCB',
  MAESTRO: 'Maestro',
  MAESTRO_NO_LUHN: 'Maestro',
  MASTERCARD: 'Mastercard',
  UNIONPAY: 'UnionPay',
  VISA: 'Visa',
};

export function normalizeBrand(brand: string) {
  return brand
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

// Turns an API brand such as "VISA" or "AMERICAN_EXPRESS" into a display name. A brand that is not
// in the list is title-cased, so a new brand still reads well. Returns null when the API could not
// identify the brand ("UNKNOWN"), so the caller can show a generic label.
export function formatCardBrand(brand: string) {
  const normalized = normalizeBrand(brand);

  if (normalized === '' || normalized === 'UNKNOWN') {
    return null;
  }

  return (
    brandNames[normalized] ??
    normalized
      .split('_')
      .filter(Boolean)
      .map((word) => `${word.charAt(0)}${word.slice(1).toLowerCase()}`)
      .join(' ')
  );
}

// Formats an expiry as MM/YY.
export function formatCardExpiry({ month, year }: CardExpiry) {
  return `${String(month).padStart(2, '0')}/${String(year).slice(-2).padStart(2, '0')}`;
}

// A card is valid through the last day of its expiry month.
export function isCardExpired({ month, year }: CardExpiry, now: Date = new Date()) {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;

  return year < currentYear || (year === currentYear && month < currentMonth);
}

// The API returns the trailing characters of a bank account number, usually bare ("56789") but
// sometimes already masked ("****6789"). Returns the bare characters, so the card can add its own
// mask either way.
export function formatAccountNumberEnding(maskedAccountNumber: string) {
  return maskedAccountNumber.trim().replace(/^[*•●·xX\s-]+/, '');
}
