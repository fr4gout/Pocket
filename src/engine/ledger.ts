import { formatMoney } from './money';
import { addDays, diffDays, inRange, monthKey, monthRange, nextOccurrence, shiftMonth, toISO, fromISO } from './dates';
import type {
  Account,
  Bill,
  Budget,
  Category,
  DateRange,
  Goal,
  GoalEntry,
  ID,
  ISODate,
  Ledger,
  Minor,
  Transaction,
} from './types';

/* ───────────────────────── Account balances ───────────────────────── */

/** Signed effect of one transaction on one account. */
export function accountDelta(tx: Transaction, accountId: ID): Minor {
  switch (tx.type) {
    case 'income':
    case 'refund':
      return tx.accountId === accountId ? tx.amount : 0;
    case 'expense':
      return tx.accountId === accountId ? -tx.amount : 0;
    case 'transfer': {
      let d = 0;
      if (tx.accountId === accountId) d -= tx.amount;
      if (tx.toAccountId === accountId) d += tx.amount;
      return d;
    }
  }
}

export function balances(ledger: Pick<Ledger, 'accounts' | 'transactions'>, asOf?: ISODate): Map<ID, Minor> {
  const map = new Map<ID, Minor>();
  for (const a of ledger.accounts) map.set(a.id, a.openingBalance);
  for (const tx of ledger.transactions) {
    if (asOf && tx.date > asOf) continue;
    // No account = not from a tracked account: counts in plan/reports, moves no balance.
    if (tx.accountId && map.has(tx.accountId)) map.set(tx.accountId, map.get(tx.accountId)! + accountDelta(tx, tx.accountId));
    if (tx.type === 'transfer' && tx.toAccountId && map.has(tx.toAccountId)) {
      map.set(tx.toAccountId, map.get(tx.toAccountId)! + accountDelta(tx, tx.toAccountId));
    }
  }
  return map;
}

export interface NetWorth {
  assets: Minor;
  liabilities: Minor; // positive number = owed
  net: Minor;
}

export function netWorth(ledger: Pick<Ledger, 'accounts' | 'transactions'>, asOf?: ISODate): NetWorth {
  const bal = balances(ledger, asOf);
  let assets = 0;
  let liabilities = 0;
  for (const a of ledger.accounts) {
    const b = bal.get(a.id) ?? 0;
    if (b >= 0) assets += b;
    else liabilities += -b;
  }
  return { assets, liabilities, net: assets - liabilities };
}

export interface CreditStatus {
  owed: Minor;
  limit: Minor;
  available: Minor;
  utilisation: number; // 0..1+
}

/** A card balance is negative while debt is outstanding. */
export function creditStatus(account: Account, balance: Minor): CreditStatus {
  const owed = Math.max(0, -balance);
  const limit = account.creditLimit ?? 0;
  return {
    owed,
    limit,
    available: limit - owed,
    utilisation: limit > 0 ? owed / limit : 0,
  };
}

/* ───────────────────────── Period summaries ───────────────────────── */

export interface PeriodSummary {
  income: Minor;
  /** Gross spending before refunds. */
  grossExpense: Minor;
  refunds: Minor;
  /** Spending net of refunds. */
  expense: Minor;
  net: Minor;
  count: number;
}

/**
 * Transfers (including credit card repayments) are excluded entirely.
 * Refunds reduce spending rather than counting as income.
 */
export function summarize(txs: Transaction[], range: DateRange, accountIds?: Set<ID>): PeriodSummary {
  let income = 0;
  let grossExpense = 0;
  let refunds = 0;
  let count = 0;
  for (const tx of txs) {
    if (!inRange(tx.date, range)) continue;
    if (accountIds && !accountIds.has(tx.accountId ?? '')) continue;
    if (tx.type === 'transfer') continue;
    count++;
    if (tx.type === 'income') income += tx.amount;
    else if (tx.type === 'expense') grossExpense += tx.amount;
    else if (tx.type === 'refund') refunds += tx.amount;
  }
  const expense = grossExpense - refunds;
  return { income, grossExpense, refunds, expense, net: income - expense, count };
}

/** Category of a refund is inherited from the purchase it refunds. */
export function effectiveCategory(tx: Transaction, byId: Map<ID, Transaction>): ID | undefined {
  if (tx.type === 'refund' && tx.refundOf) return byId.get(tx.refundOf)?.categoryId ?? tx.categoryId;
  return tx.categoryId;
}

export function txIndex(txs: Transaction[]): Map<ID, Transaction> {
  return new Map(txs.map((t) => [t.id, t]));
}

/** Net spending per expense category in a range (refunds subtract). */
export function spendByCategory(txs: Transaction[], range: DateRange): Map<ID | 'uncategorised', Minor> {
  const byId = txIndex(txs);
  const out = new Map<ID | 'uncategorised', Minor>();
  for (const tx of txs) {
    if (!inRange(tx.date, range)) continue;
    if (tx.type !== 'expense' && tx.type !== 'refund') continue;
    const cat = effectiveCategory(tx, byId) ?? 'uncategorised';
    const sign = tx.type === 'expense' ? 1 : -1;
    out.set(cat, (out.get(cat) ?? 0) + sign * tx.amount);
  }
  return out;
}

export function incomeByCategory(txs: Transaction[], range: DateRange): Map<ID | 'uncategorised', Minor> {
  const out = new Map<ID | 'uncategorised', Minor>();
  for (const tx of txs) {
    if (tx.type !== 'income' || !inRange(tx.date, range)) continue;
    const cat = tx.categoryId ?? 'uncategorised';
    out.set(cat, (out.get(cat) ?? 0) + tx.amount);
  }
  return out;
}

/* ───────────────────────── Refunds ───────────────────────── */

export function refundedAmount(original: Transaction, txs: Transaction[], excludeId?: ID): Minor {
  let sum = 0;
  for (const t of txs) if (t.type === 'refund' && t.refundOf === original.id && t.id !== excludeId) sum += t.amount;
  return sum;
}

export function refundableRemaining(original: Transaction, txs: Transaction[], excludeId?: ID): Minor {
  if (original.type !== 'expense') return 0;
  return Math.max(0, original.amount - refundedAmount(original, txs, excludeId));
}

/* ───────────────────────── Budgets ───────────────────────── */

export interface BudgetStatus {
  budget: Budget;
  spent: Minor;
  remaining: Minor;
  progress: number; // 0..n
  state: 'ok' | 'near' | 'over';
  /** Spending pace vs. elapsed month, >1 means ahead of pace. */
  pace: number;
}

export function budgetStatuses(budgets: Budget[], txs: Transaction[], range: DateRange, now: ISODate): BudgetStatus[] {
  const spend = spendByCategory(txs, range);
  const totalDays = diffDays(range.from, range.to) + 1;
  const elapsed =
    now < range.from ? 0 : now > range.to ? totalDays : diffDays(range.from, now) + 1;
  return budgets.map((b) => {
    const spent = Math.max(0, spend.get(b.categoryId) ?? 0);
    const progress = b.amount > 0 ? spent / b.amount : spent > 0 ? 1 : 0;
    const expected = elapsed / totalDays;
    return {
      budget: b,
      spent,
      remaining: b.amount - spent,
      progress,
      state: progress > 1 ? 'over' : progress >= 0.85 ? 'near' : 'ok',
      pace: expected > 0 ? progress / expected : 0,
    };
  });
}

/* ───────────────────────── Series for charts ───────────────────────── */

export interface SeriesPoint {
  date: ISODate;
  value: Minor;
}

/** Total balance at the end of each day in the range. */
export function balanceSeries(ledger: Pick<Ledger, 'accounts' | 'transactions'>, range: DateRange): SeriesPoint[] {
  const opening = ledger.accounts.reduce((s, a) => s + a.openingBalance, 0);
  const deltaByDate = new Map<ISODate, Minor>();
  let before = opening;
  const ids = new Set(ledger.accounts.map((a) => a.id));
  for (const tx of ledger.transactions) {
    let d = 0;
    if (tx.type === 'transfer') {
      // Transfers between tracked accounts are net-zero; only count legs to/from unknown accounts.
      if (ids.has(tx.accountId ?? '')) d -= tx.amount;
      if (tx.toAccountId && ids.has(tx.toAccountId)) d += tx.amount;
    } else if (tx.accountId && ids.has(tx.accountId)) {
      d = accountDelta(tx, tx.accountId);
    }
    if (tx.date < range.from) before += d;
    else if (tx.date <= range.to) deltaByDate.set(tx.date, (deltaByDate.get(tx.date) ?? 0) + d);
  }
  const out: SeriesPoint[] = [];
  let running = before;
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    running += deltaByDate.get(day) ?? 0;
    out.push({ date: day, value: running });
  }
  return out;
}

export interface FlowPoint {
  key: string; // YYYY-MM or YYYY-MM-DD
  date: ISODate;
  income: Minor;
  expense: Minor;
}

export function monthlyFlow(txs: Transaction[], endMonth: ISODate, months: number): FlowPoint[] {
  const out: FlowPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = shiftMonth(endMonth, -i);
    const s = summarize(txs, monthRange(m));
    out.push({ key: monthKey(m), date: monthRange(m).from, income: s.income, expense: s.expense });
  }
  return out;
}

export function dailyFlow(txs: Transaction[], range: DateRange): FlowPoint[] {
  const map = new Map<ISODate, FlowPoint>();
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) map.set(d, { key: d, date: d, income: 0, expense: 0 });
  for (const tx of txs) {
    const p = map.get(tx.date);
    if (!p) continue;
    if (tx.type === 'income') p.income += tx.amount;
    else if (tx.type === 'expense') p.expense += tx.amount;
    else if (tx.type === 'refund') p.expense -= tx.amount;
  }
  return [...map.values()];
}

/** Cumulative net spending through the month, compared with the previous month on the same day. */
export function cumulativeSpend(txs: Transaction[], month: ISODate): { current: SeriesPoint[]; previous: SeriesPoint[] } {
  const build = (m: ISODate) => {
    const flow = dailyFlow(txs, monthRange(m));
    let run = 0;
    return flow.map((p) => ({ date: p.date, value: (run += p.expense) }));
  };
  return { current: build(month), previous: build(shiftMonth(month, -1)) };
}

/* ───────────────────────── Bills & recurring ───────────────────────── */

export interface Occurrence {
  bill: Bill;
  date: ISODate;
}

/** All unpaid occurrences of a bill on or before `upTo`. Capped to avoid runaway loops. */
export function dueOccurrences(bill: Bill, upTo: ISODate, cap = 120): ISODate[] {
  const out: ISODate[] = [];
  if (!bill.active) return out;
  let d = bill.nextDue;
  while (d <= upTo && out.length < cap) {
    out.push(d);
    d = nextOccurrence(d, bill.cadence, bill.anchorDay);
  }
  return out;
}

export function upcoming(bills: Bill[], from: ISODate, days: number): Occurrence[] {
  const to = addDays(from, days);
  const out: Occurrence[] = [];
  for (const b of bills) {
    if (!b.active) continue;
    let d = b.nextDue;
    let guard = 0;
    while (d <= to && guard++ < 60) {
      out.push({ bill: b, date: d });
      d = nextOccurrence(d, b.cadence, b.anchorDay);
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.bill.name.localeCompare(b.bill.name)));
}

/** Monthly-equivalent cost of all active subscriptions/bills. */
export function monthlyCommitment(bills: Bill[]): Minor {
  const factor: Record<Bill['cadence'], [number, number]> = {
    weekly: [52, 12],
    monthly: [1, 1],
    quarterly: [1, 3],
    yearly: [1, 12],
  };
  let total = 0;
  for (const b of bills) {
    if (!b.active) continue;
    const [num, den] = factor[b.cadence];
    total += Math.round((b.amount * num) / den);
  }
  return total;
}

export interface PostResult {
  transactions: Transaction[];
  bills: Bill[];
}

/**
 * Turn due occurrences of auto-post bills into expense transactions and advance `nextDue`.
 * Pure: the caller persists the result. Idempotent because `nextDue` moves forward.
 */
export function postDueBills(
  bills: Bill[],
  now: ISODate,
  makeId: () => ID,
  stamp: string,
): PostResult {
  const transactions: Transaction[] = [];
  const updated: Bill[] = [];
  for (const b of bills) {
    if (!b.active || !b.autoPost) continue;
    const dates = dueOccurrences(b, now);
    if (dates.length === 0) continue;
    for (const date of dates) {
      transactions.push({
        id: makeId(),
        type: 'expense',
        amount: b.amount,
        accountId: b.accountId,
        categoryId: b.categoryId,
        date,
        description: b.name,
        billId: b.id,
        createdAt: stamp,
        updatedAt: stamp,
      });
    }
    updated.push({ ...b, nextDue: nextOccurrence(dates[dates.length - 1], b.cadence, b.anchorDay) });
  }
  return { transactions, bills: updated };
}

/** Mark one occurrence paid manually. */
export function payBill(bill: Bill, accountId: ID, date: ISODate, id: ID, stamp: string): PostResult {
  return {
    transactions: [
      {
        id,
        type: 'expense',
        amount: bill.amount,
        accountId,
        categoryId: bill.categoryId,
        date,
        description: bill.name,
        billId: bill.id,
        createdAt: stamp,
        updatedAt: stamp,
      },
    ],
    bills: [{ ...bill, nextDue: nextOccurrence(bill.nextDue, bill.cadence, bill.anchorDay) }],
  };
}

/* ───────────────────────── Goals ───────────────────────── */

export interface GoalStatus {
  goal: Goal;
  saved: Minor;
  progress: number;
  remaining: Minor;
  /** Amount per month needed to hit the deadline, if any. */
  perMonth?: Minor;
}

export function goalStatus(goal: Goal, entries: GoalEntry[], now: ISODate): GoalStatus {
  const saved = entries.filter((e) => e.goalId === goal.id).reduce((s, e) => s + e.amount, 0);
  const remaining = Math.max(0, goal.target - saved);
  let perMonth: Minor | undefined;
  if (goal.deadline && remaining > 0) {
    const months = Math.max(1, Math.ceil(diffDays(now, goal.deadline) / 30.44));
    perMonth = Math.ceil(remaining / months);
  }
  return { goal, saved, remaining, progress: goal.target > 0 ? saved / goal.target : 0, perMonth };
}

/* ───────────────────────── Validation ───────────────────────── */

export type TxDraft = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'> & { id?: ID };

export function validateTransaction(draft: TxDraft, ledger: Ledger): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Number.isSafeInteger(draft.amount) || draft.amount <= 0) errors.amount = 'Enter an amount greater than zero';
  // Income/expense may skip the account (not from a tracked account); transfers and refunds can't.
  const from = ledger.accounts.find((a) => a.id === draft.accountId);
  if (draft.accountId ? !from : draft.type === 'transfer' || draft.type === 'refund') errors.accountId = 'Choose an account';
  if (draft.type === 'transfer') {
    if (!draft.toAccountId) errors.toAccountId = 'Choose where the money goes';
    else if (draft.toAccountId === draft.accountId) errors.toAccountId = 'Pick a different account';
    else if (!ledger.accounts.find((a) => a.id === draft.toAccountId)) errors.toAccountId = 'Account not found';
  }
  if (draft.type === 'income' || draft.type === 'expense') {
    const cat = draft.categoryId ? ledger.categories.find((c) => c.id === draft.categoryId) : undefined;
    if (draft.categoryId && !cat) errors.categoryId = 'Category not found';
    if (cat && cat.kind !== draft.type) errors.categoryId = `Pick an ${draft.type} category`;
  }
  if (draft.type === 'refund') {
    const original = draft.refundOf ? ledger.transactions.find((t) => t.id === draft.refundOf) : undefined;
    if (draft.refundOf && !original) errors.refundOf = 'Original purchase not found';
    if (original) {
      if (original.type !== 'expense') errors.refundOf = 'Only purchases can be refunded';
      else {
        const left = refundableRemaining(original, ledger.transactions, draft.id);
        if (draft.amount > left) errors.amount = `Refund can't exceed the ${formatMoney(left)} still unrefunded`;
      }
    }
  }
  if (draft.debtId) {
    if (draft.type !== 'expense') errors.debtId = 'Debt payments must be expenses';
    else if (!ledger.debts.find((d) => d.id === draft.debtId)) errors.debtId = 'Debt not found';
  }
  if (draft.billId && !ledger.bills.find((b) => b.id === draft.billId)) errors.billId = 'Bill not found';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) errors.date = 'Choose a date';
  if (draft.description.length > 140) errors.description = 'Keep it under 140 characters';
  return errors;
}

/** Deleting an account or category must not orphan data. Returns blocking reasons. */
export function deletionBlockers(ledger: Ledger, kind: 'account' | 'category', id: ID): string[] {
  const out: string[] = [];
  if (kind === 'account') {
    const n = ledger.transactions.filter((t) => t.accountId === id || t.toAccountId === id).length;
    if (n) out.push(`${n} transaction${n === 1 ? '' : 's'} use this account`);
    const b = ledger.bills.filter((x) => x.accountId === id).length;
    if (b) out.push(`${b} bill${b === 1 ? '' : 's'} charge this account`);
  } else {
    const n = ledger.transactions.filter((t) => t.categoryId === id).length;
    if (n) out.push(`${n} transaction${n === 1 ? '' : 's'} use this category`);
    if (ledger.budgets.some((b) => b.categoryId === id)) out.push('A budget uses this category');
    const b = ledger.bills.filter((x) => x.categoryId === id).length;
    if (b) out.push(`${b} bill${b === 1 ? '' : 's'} use this category`);
  }
  return out;
}

/* ───────────────────────── Misc ───────────────────────── */

export function sortTx(txs: Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
}

export function categoryMap(cats: Category[]): Map<ID, Category> {
  return new Map(cats.map((c) => [c.id, c]));
}

export function lastNDays(now: ISODate, n: number): DateRange {
  return { from: addDays(now, -(n - 1)), to: now };
}

export function yearRange(now: ISODate): DateRange {
  const y = fromISO(now).getFullYear();
  return { from: toISO(new Date(y, 0, 1)), to: toISO(new Date(y, 11, 31)) };
}
