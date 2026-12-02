import type { Minor, TxType } from './types';

export const CURRENCY = { code: 'BDT', symbol: '৳', minorDigits: 2 } as const;

const SCALE = 10 ** CURRENCY.minorDigits;

/**
 * Parse a user-typed amount into minor units without touching floats.
 * Accepts "1,50,000", "1500.5", "৳ 2,000.75", "-300". Returns null when invalid.
 */
export function parseMoney(input: string): Minor | null {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[৳,\s_]/g, '').replace(/^tk\.?/i, '');
  if (s === '') return null;
  let negative = false;
  if (s.startsWith('-') || s.startsWith('−')) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!/^\d*(\.\d*)?$/.test(s) || s === '.' || s === '') return null;
  const [whole = '0', frac = ''] = s.split('.');
  if (frac.length > CURRENCY.minorDigits) {
    // Reject more precision than the currency carries rather than silently rounding money.
    if (/[1-9]/.test(frac.slice(CURRENCY.minorDigits))) return null;
  }
  const fracPadded = (frac + '00').slice(0, CURRENCY.minorDigits);
  const value = Number(whole || '0') * SCALE + Number(fracPadded);
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

/** South Asian digit grouping: 1,00,00,000 */
export function groupIndian(intDigits: string): string {
  if (intDigits.length <= 3) return intDigits;
  const last3 = intDigits.slice(-3);
  let rest = intDigits.slice(0, -3);
  const parts: string[] = [];
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest) parts.unshift(rest);
  return parts.join(',') + ',' + last3;
}

export interface FormatOptions {
  /** Show the ৳ symbol. Default true. */
  symbol?: boolean;
  /** 'auto' drops .00 on whole amounts; 'always' keeps two decimals. */
  decimals?: 'auto' | 'always' | 'never';
  /** Prefix + for positive values. */
  plus?: boolean;
  /** Compact: 1.2L, 3.4Cr, 12.5K */
  compact?: boolean;
}

export function formatMoney(minor: Minor, opts: FormatOptions = {}): string {
  const { symbol = true, decimals = 'auto', plus = false, compact = false } = opts;
  const neg = minor < 0;
  const abs = Math.abs(minor);
  let body: string;
  if (compact && abs >= 1000 * SCALE) {
    const units = abs / SCALE;
    if (units >= 1e7) body = trim1(units / 1e7) + 'Cr';
    else if (units >= 1e5) body = trim1(units / 1e5) + 'L';
    else body = trim1(units / 1e3) + 'K';
  } else {
    const whole = Math.floor(abs / SCALE);
    const frac = abs % SCALE;
    body = groupIndian(String(whole));
    const showFrac = decimals === 'always' || (decimals === 'auto' && frac !== 0);
    if (showFrac) body += '.' + String(frac).padStart(CURRENCY.minorDigits, '0');
  }
  const sign = neg ? '−' : plus && minor > 0 ? '+' : '';
  return `${sign}${symbol ? CURRENCY.symbol : ''}${body}`;
}

function trim1(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** Plain decimal string for inputs and CSV ("1500.50"). */
export function toDecimalString(minor: Minor): string {
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const s = `${Math.floor(abs / SCALE)}.${String(abs % SCALE).padStart(CURRENCY.minorDigits, '0')}`;
  return neg ? '-' + s : s;
}

export const TX_GLYPH: Record<TxType, string> = {
  income: '+',
  expense: '−',
  transfer: '↔',
  refund: '+',
};

/** "+ ৳5,000", "− ৳1,500", "↔ ৳2,000" */
export function formatTxAmount(type: TxType, amount: Minor): string {
  return `${TX_GLYPH[type]} ${formatMoney(amount)}`;
}

/** Integer percentage helper that never divides by zero. */
export function ratio(part: Minor, whole: Minor): number {
  if (whole <= 0) return part > 0 ? 1 : 0;
  return part / whole;
}
