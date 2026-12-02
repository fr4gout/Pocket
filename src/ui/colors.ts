/**
 * Category & account colours. A small, tuned palette (readable on #050505 and #FAFAFA)
 * assigned deterministically so a category keeps its colour everywhere.
 */
/** 12 category colour slots. Actual colours come from the active palette in tokens.css. */
export const PALETTE = Array.from({ length: 12 }, (_, i) => `var(--cat-${i})`);

/** Fixed slots where a category has an obvious association. */
const NAMED: Record<string, number> = {
  food: 0,
  basket: 11,
  transport: 2,
  home: 1,
  bolt: 4,
  wifi: 9,
  people: 3,
  heart: 6,
  book: 7,
  bag: 8,
  scissors: 10,
  film: 8,
  briefcase: 5,
  spark: 4,
  store: 7,
  laptop: 9,
  gift: 3,
  loan: 6,
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

export function categoryColor(c?: { id: string; icon?: string } | null): string {
  if (!c) return 'var(--text-3)';
  return PALETTE[c.icon && NAMED[c.icon] !== undefined ? NAMED[c.icon] : hash(c.id) % PALETTE.length];
}

/** Brand-recognisable account colours (bKash pink, Nagad orange, Rocket purple). */
export const ACCOUNT_COLOR: Record<string, string> = {
  cash: 'var(--acc-cash)',
  bank: 'var(--acc-bank)',
  bkash: 'var(--acc-bkash)',
  nagad: 'var(--acc-nagad)',
  rocket: 'var(--acc-rocket)',
  savings: 'var(--acc-savings)',
  credit: 'var(--acc-credit)',
};
