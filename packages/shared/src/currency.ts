export const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

const CURRENCY_DECIMALS: Record<string, number> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  INR: 2,
};

export function getCurrencyDecimals(currency: string): number {
  return CURRENCY_DECIMALS[currency.toUpperCase()] ?? 2;
}

/**
 * Converts major units (e.g., 1250.50 USD) to exact integer minor units (125050 cents).
 */
export function toMinorUnits(majorAmount: number, currency = 'USD'): number {
  if (!Number.isFinite(majorAmount)) {
    throw new Error('Invalid monetary amount');
  }
  const factor = Math.pow(10, getCurrencyDecimals(currency));
  return Math.round(majorAmount * factor);
}

/**
 * Converts integer minor units to major float for display only.
 */
export function fromMinorUnits(minorAmount: number | bigint, currency = 'USD'): number {
  const num = typeof minorAmount === 'bigint' ? Number(minorAmount) : minorAmount;
  const factor = Math.pow(10, getCurrencyDecimals(currency));
  return num / factor;
}

/**
 * Computes weighted revenue in minor units using integer rounding.
 * probabilityPercent is 0..100.
 */
export function computeWeightedMinor(amountMinor: number | bigint, probabilityPercent: number): number {
  const base = typeof amountMinor === 'bigint' ? Number(amountMinor) : amountMinor;
  const clamped = Math.max(0, Math.min(100, probabilityPercent));
  return Math.round((base * clamped) / 100);
}

export function formatMinorCurrency(minorAmount: number | bigint, currency = 'USD'): string {
  const major = fromMinorUnits(minorAmount, currency);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency.toUpperCase()} ${major.toFixed(2)}`;
  }
}

export function bigIntToSafeNumber(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === 'bigint' ? Number(value) : value;
}
