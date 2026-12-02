import type { Cadence, DateRange, ISODate } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

export function toISO(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromISO(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return toISO(fromISO(s)) === s;
}

export const today = (): ISODate => toISO(new Date());

export function daysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate();
}

export function addDays(s: ISODate, n: number): ISODate {
  const d = fromISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

/** Add months, clamping to month end while remembering the anchor day (Jan 31 → Feb 28 → Mar 31). */
export function addMonths(s: ISODate, n: number, anchorDay?: number): ISODate {
  const d = fromISO(s);
  const anchor = anchorDay ?? d.getDate();
  const total = d.getFullYear() * 12 + d.getMonth() + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  const day = Math.min(anchor, daysInMonth(y, m));
  return toISO(new Date(y, m, day));
}

export function nextOccurrence(s: ISODate, cadence: Cadence, anchorDay?: number): ISODate {
  switch (cadence) {
    case 'weekly':
      return addDays(s, 7);
    case 'monthly':
      return addMonths(s, 1, anchorDay);
    case 'quarterly':
      return addMonths(s, 3, anchorDay);
    case 'yearly':
      return addMonths(s, 12, anchorDay);
  }
}

export function monthKey(s: ISODate): string {
  return s.slice(0, 7);
}

export function monthRange(s: ISODate): DateRange {
  const d = fromISO(s);
  return {
    from: toISO(new Date(d.getFullYear(), d.getMonth(), 1)),
    to: toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
  };
}

export function shiftMonth(s: ISODate, n: number): ISODate {
  return addMonths(monthRange(s).from, n, 1);
}

export function inRange(s: ISODate, r: DateRange): boolean {
  return s >= r.from && s <= r.to;
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / 86_400_000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function fmtMonth(s: ISODate, long = false): string {
  const d = fromISO(s);
  const name = long
    ? d.toLocaleString('en-GB', { month: 'long' })
    : MONTHS[d.getMonth()];
  return `${name} ${d.getFullYear()}`;
}

export function fmtDate(s: ISODate, style: 'short' | 'long' | 'relative' = 'short'): string {
  const d = fromISO(s);
  if (style === 'relative') {
    const diff = diffDays(today(), s);
    if (diff === 0) return 'Today';
    if (diff === -1) return 'Yesterday';
    if (diff === 1) return 'Tomorrow';
    if (diff > 1 && diff < 7) return `In ${diff} days`;
  }
  if (style === 'long') return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()}`;
}

export const CADENCE_LABEL: Record<Cadence, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

/**
 * Budget period that contains `anchor`, for a cycle that starts on `startDay`
 * (1 = calendar month; 25 = salary cycle 25 Nov → 24 Dec). Clamps for short months.
 */
export function cycleRange(anchor: ISODate, startDay = 1): DateRange {
  if (startDay <= 1) return monthRange(anchor);
  const d = fromISO(anchor);
  const y = d.getFullYear();
  const m = d.getMonth();
  const startThis = toISO(new Date(y, m, Math.min(startDay, daysInMonth(y, m))));
  const from = anchor >= startThis ? startThis : addMonths(toISO(new Date(y, m, 1)), -1, startDay);
  const nextStart = addMonths(from, 1, startDay);
  return { from, to: addDays(nextStart, -1) };
}

/** Shift a cycle by n periods, returning a date inside the target cycle. */
export function shiftCycle(anchor: ISODate, n: number, startDay = 1): ISODate {
  return addMonths(cycleRange(anchor, startDay).from, n, Math.max(1, startDay));
}

/** Label a cycle: "July 2026" for calendar months, "25 Jun – 24 Jul" otherwise. */
export function fmtCycle(r: DateRange): string {
  const a = fromISO(r.from);
  if (a.getDate() === 1 && monthRange(r.from).to === r.to) return fmtMonth(r.from, true);
  return `${fmtDate(r.from)} – ${fmtDate(r.to)}`;
}

/** The date in range r falling on day-of-month `day` (clamped), or undefined if none. */
export function dayInRange(r: DateRange, day: number): ISODate | undefined {
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const dt = fromISO(d);
    const want = Math.min(day, daysInMonth(dt.getFullYear(), dt.getMonth()));
    if (dt.getDate() === want) return d;
  }
  return undefined;
}
