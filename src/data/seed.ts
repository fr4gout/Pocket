/**
 * Starting data. Default categories are created for every new vault.
 * Sample data is only created when the user explicitly picks "Explore with sample data"
 * during onboarding — production screens never contain hard-coded figures.
 */
import { addDays, addMonths, emptyLedger, fromISO, monthRange, today, type Category, type Ledger, type Transaction } from '../engine';
import { now, uid } from './store';

export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Salary', kind: 'income', icon: 'briefcase', archived: false },
  { name: 'Bonus', kind: 'income', icon: 'spark', archived: false },
  { name: 'Business', kind: 'income', icon: 'store', archived: false },
  { name: 'Freelance', kind: 'income', icon: 'laptop', archived: false },
  { name: 'Gifts', kind: 'income', icon: 'gift', archived: false },
  { name: 'Other income', kind: 'income', icon: 'plus', archived: false },
  { name: 'Food & dining', kind: 'expense', icon: 'food', archived: false },
  { name: 'Market', kind: 'expense', icon: 'basket', archived: false },
  { name: 'Transport', kind: 'expense', icon: 'transport', archived: false },
  { name: 'Rent', kind: 'expense', icon: 'home', archived: false },
  { name: 'Utilities', kind: 'expense', icon: 'bolt', archived: false },
  { name: 'Mobile & internet', kind: 'expense', icon: 'wifi', archived: false },
  { name: 'Family', kind: 'expense', icon: 'people', archived: false },
  { name: 'Health', kind: 'expense', icon: 'heart', archived: false },
  { name: 'Education', kind: 'expense', icon: 'book', archived: false },
  { name: 'Shopping', kind: 'expense', icon: 'bag', archived: false },
  { name: 'Personal care', kind: 'expense', icon: 'scissors', archived: false },
  { name: 'Entertainment', kind: 'expense', icon: 'film', archived: false },
  { name: 'Fees & charges', kind: 'expense', icon: 'fee', archived: false },
  { name: 'Untracked', kind: 'expense', icon: 'untracked', archived: false },
  { name: 'Untracked income', kind: 'income', icon: 'untracked', archived: false },
  { name: 'Extra', kind: 'expense', icon: 'dots', archived: false },
];

/** Built-in categories the tracking features rely on. Created on demand for older vaults. */
export const SYSTEM_CATEGORY = {
  untracked: { name: 'Untracked', kind: 'expense', icon: 'untracked' },
  untrackedIn: { name: 'Untracked income', kind: 'income', icon: 'untracked' },
  fees: { name: 'Fees & charges', kind: 'expense', icon: 'fee' },
  extra: { name: 'Extra', kind: 'expense', icon: 'dots' },
} as const;

export function starterLedger(): Ledger {
  const l = emptyLedger();
  l.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }));
  return l;
}

/** A realistic three-month history for exploring the app. */
export function sampleLedger(): Ledger {
  const l = starterLedger();
  const stamp = now();
  const t0 = today();
  const cat = (name: string) => l.categories.find((c) => c.name === name)!.id;
  const acc = (id: string, name: string, type: any, opening: number, extra: object = {}) => {
    const a = { id, name, type, openingBalance: opening, archived: false, createdAt: stamp, sort: l.accounts.length, ...extra };
    l.accounts.push(a);
    return a.id;
  };
  const bank = acc(uid(), 'DBBL Savings', 'bank', 48_500_00, { label: '•• 2041' });
  const cash = acc(uid(), 'Wallet', 'cash', 3_200_00);
  const bkash = acc(uid(), 'bKash', 'bkash', 4_750_00, { label: '017•• ••• 482' });
  const nagad = acc(uid(), 'Nagad', 'nagad', 1_200_00);
  const card = acc(uid(), 'City Bank Visa', 'credit', -6_400_00, { creditLimit: 80_000_00, label: '•• 7731' });
  const savings = acc(uid(), 'Brac Bank DPS', 'savings', 120_000_00);

  const start = addMonths(monthRange(t0).from, -2, 1);
  const txs: Transaction[] = [];
  const add = (p: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>) => {
    if (p.date > t0) return;
    const t = { ...p, id: uid(), createdAt: stamp, updatedAt: stamp };
    txs.push(t);
    return t;
  };

  // Bills & debts
  const rent = { id: uid(), name: 'House rent', kind: 'bill' as const, amount: 18_000_00, accountId: bank, categoryId: cat('Rent'), cadence: 'monthly' as const, anchorDay: 7, nextDue: '', autoPost: false, active: true };
  const elec = { id: uid(), name: 'Electricity (DESCO)', kind: 'bill' as const, amount: 1_850_00, accountId: bkash, categoryId: cat('Utilities'), cadence: 'monthly' as const, anchorDay: 8, nextDue: '', autoPost: false, active: true };
  const net = { id: uid(), name: 'Internet', kind: 'bill' as const, amount: 1_000_00, accountId: bkash, categoryId: cat('Mobile & internet'), cadence: 'monthly' as const, anchorDay: 8, nextDue: '', autoPost: false, active: true };
  const maid = { id: uid(), name: 'Maid salary', kind: 'bill' as const, amount: 3_500_00, accountId: cash, categoryId: cat('Family'), cadence: 'monthly' as const, anchorDay: 8, nextDue: '', autoPost: false, active: true };
  const spotify = { id: uid(), name: 'Spotify', kind: 'subscription' as const, amount: 199_00, accountId: card, categoryId: cat('Entertainment'), cadence: 'monthly' as const, anchorDay: 14, nextDue: '', autoPost: false, active: true };
  const icloud = { id: uid(), name: 'Google One', kind: 'subscription' as const, amount: 1_300_00, accountId: card, categoryId: cat('Mobile & internet'), cadence: 'yearly' as const, anchorDay: 21, nextDue: '', autoPost: false, active: true };
  const bills = [rent, elec, net, maid, spotify, icloud];
  const loan = { id: uid(), name: 'Loan from Rafi', lender: 'Rafi', principal: 30_000_00, monthlyPayment: 5_000_00, dueDay: 10, active: true, createdAt: stamp };
  l.debts = [loan];

  for (let m = 0; m < 3; m++) {
    const ms = addMonths(start, m, 1);
    const d = (day: number) => addDays(ms, day - 1);
    add({ type: 'income', amount: 62_000_00, accountId: bank, categoryId: cat('Salary'), date: d(1), description: 'Salary', merchant: 'Kite Games Studio' });
    if (m === 1) add({ type: 'income', amount: 8_500_00, accountId: bkash, categoryId: cat('Freelance'), date: d(18), description: 'Logo project', merchant: 'Fiverr' });
    add({ type: 'transfer', amount: 9_000_00, accountId: bank, toAccountId: bkash, date: d(2), description: 'Top-up' });
    add({ type: 'transfer', amount: 1_500_00, accountId: bkash, toAccountId: nagad, date: d(15), description: 'Nagad top-up' });
    add({ type: 'transfer', amount: 20_000_00, accountId: bank, toAccountId: cash, date: d(3), description: 'ATM withdrawal' });
    for (const b of bills) {
      if (b.cadence === 'yearly' && m !== 1) continue;
      add({ type: 'expense', amount: b.amount, accountId: b.accountId, categoryId: b.categoryId, date: d(b.anchorDay), description: b.name, billId: b.id });
    }
    add({ type: 'expense', amount: 5_000_00, accountId: bank, date: d(10), description: 'Loan repayment', debtId: loan.id });
    add({ type: 'transfer', amount: 10_000_00, accountId: bank, toAccountId: savings, date: d(5), description: 'DPS instalment' });
    const food = [420, 260, 380, 690, 310, 1_250, 540, 220, 875, 330, 460];
    food.forEach((amt, i) => add({ type: 'expense', amount: amt * 100, accountId: i % 3 === 0 ? bkash : cash, categoryId: cat('Food & dining'), date: d(2 + i * 2.6 | 0), description: ['Lunch', 'Tea & snacks', 'Dinner out', 'Kacchi Bhai', 'Foodpanda'][i % 5], merchant: i % 4 === 0 ? 'Foodpanda' : undefined }));
    [1_850, 2_400, 1_620, 2_100].forEach((amt, i) => add({ type: 'expense', amount: amt * 100, accountId: cash, categoryId: cat('Market'), date: d(4 + i * 7), description: 'Weekly bazar', merchant: 'Karwan Bazar' }));
    [180, 240, 320, 150, 410, 220, 260].forEach((amt, i) => add({ type: 'expense', amount: amt * 100, accountId: i % 2 ? bkash : cash, categoryId: cat('Transport'), date: d(3 + i * 4), description: i % 2 ? 'Pathao' : 'Rickshaw & CNG' }));
    add({ type: 'expense', amount: 4_000_00, accountId: bkash, categoryId: cat('Family'), date: d(12), description: 'Sent to Ammu' });
    add({ type: 'expense', amount: 450_00, accountId: cash, categoryId: cat('Personal care'), date: d(16), description: 'Hair cut' });
    if (m === 2) {
      const buy = add({ type: 'expense', amount: 7_800_00, accountId: card, categoryId: cat('Shopping'), date: d(6), description: 'Sneakers', merchant: 'Daraz' });
      if (buy) add({ type: 'refund', amount: 2_300_00, accountId: card, refundOf: buy.id, date: d(11), description: 'Partial refund — size exchange', merchant: 'Daraz' });
      add({ type: 'transfer', amount: 6_400_00, accountId: bank, toAccountId: card, date: d(9), description: 'Card bill payment' });
    }
    if (m === 1) add({ type: 'expense', amount: 2_900_00, accountId: card, categoryId: cat('Health'), date: d(20), description: 'Pharmacy', merchant: 'Lazz Pharma' });
    add({ type: 'expense', amount: 1_200_00, accountId: nagad, categoryId: cat('Entertainment'), date: d(22), description: 'Movie night', merchant: 'Star Cineplex' });
  }
  l.transactions = txs;

  // Bills' next due = first anchor date after today
  for (const b of bills) {
    let nd = addDays(start, b.anchorDay - 1);
    const step = b.cadence === 'yearly' ? 12 : 1;
    if (b.cadence === 'yearly') nd = addMonths(nd, 1, b.anchorDay);
    while (nd <= t0 || txs.some((t) => t.billId === b.id && t.date === nd)) nd = addMonths(nd, step, b.anchorDay);
    b.nextDue = nd;
  }
  l.bills = bills;

  l.budgets = [
    { id: uid(), categoryId: cat('Salary'), amount: 62_000_00 },
    { id: uid(), categoryId: cat('Bonus'), amount: 0 },
    { id: uid(), categoryId: cat('Food & dining'), amount: 5_000_00 },
    { id: uid(), categoryId: cat('Market'), amount: 7_000_00 },
    { id: uid(), categoryId: cat('Transport'), amount: 2_000_00 },
    { id: uid(), categoryId: cat('Family'), amount: 4_000_00 },
    { id: uid(), categoryId: cat('Shopping'), amount: 2_500_00 },
    { id: uid(), categoryId: cat('Entertainment'), amount: 1_000_00 },
  ];

  const laptop = { id: uid(), name: 'New laptop', target: 1_20_000_00, monthlyPlan: 3_000_00, deadline: addMonths(t0, 12), createdAt: stamp, archived: false };
  const trip = { id: uid(), name: "Cox's Bazar trip", target: 25_000_00, monthlyPlan: 2_000_00, deadline: addMonths(t0, 6), createdAt: stamp, archived: false };
  const fund = { id: uid(), name: 'Emergency fund', target: 2_00_000_00, monthlyPlan: 5_000_00, createdAt: stamp, archived: false };
  l.goals = [laptop, trip, fund];
  for (let m = 0; m < 3; m++) {
    const d = addDays(addMonths(start, m, 1), 4);
    if (d > t0) continue;
    l.goalEntries.push({ id: uid(), goalId: laptop.id, amount: 3_000_00, date: d });
    l.goalEntries.push({ id: uid(), goalId: trip.id, amount: m === 2 ? 1_000_00 : 2_000_00, date: d });
    l.goalEntries.push({ id: uid(), goalId: fund.id, amount: 5_000_00, date: d });
  }
  l.goalEntries.push({ id: uid(), goalId: fund.id, amount: 40_000_00, date: start, note: 'Starting balance' });
  void fromISO;
  return l;
}
