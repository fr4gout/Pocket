/**
 * Category & account colours. A small, tuned palette (readable on #050505 and #FAFAFA)
 * assigned deterministically so a category keeps its colour everywhere.
 */
export const PALETTE = [
  '#f97316', // orange
  '#a78bfa', // violet
  '#38bdf8', // sky
  '#f472b6', // pink
  '#facc15', // yellow
  '#4ade80', // green
  '#fb7185', // rose
  '#2dd4bf', // teal
  '#c084fc', // purple
  '#60a5fa', // blue
  '#fdba74', // peach
  '#a3e635', // lime
];

/** Fixed colours where a category has an obvious association. */
const NAMED: Record<string, string> = {
  food: '#f97316',
  basket: '#a3e635',
  transport: '#38bdf8',
  home: '#a78bfa',
  bolt: '#facc15',
  wifi: '#60a5fa',
  people: '#f472b6',
  heart: '#fb7185',
  book: '#2dd4bf',
  bag: '#c084fc',
  scissors: '#fdba74',
  film: '#e879f9',
  briefcase: '#34d399',
  spark: '#facc15',
  store: '#2dd4bf',
  laptop: '#60a5fa',
  gift: '#f472b6',
  loan: '#fb7185',
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

export function categoryColor(c?: { id: string; icon?: string } | null): string {
  if (!c) return '#9ca3af';
  return (c.icon && NAMED[c.icon]) || PALETTE[hash(c.id) % PALETTE.length];
}

/** Brand-recognisable account colours (bKash pink, Nagad orange, Rocket purple). */
export const ACCOUNT_COLOR: Record<string, string> = {
  cash: '#34d399',
  bank: '#60a5fa',
  bkash: '#e2136e',
  nagad: '#f7931e',
  rocket: '#8c3494',
  savings: '#2dd4bf',
  credit: '#a78bfa',
};
