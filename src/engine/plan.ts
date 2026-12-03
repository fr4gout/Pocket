/**
 * Monthly Plan — the budget-vs-actual sheet (Overview, Cashflow, Income, Bills,
 * Savings, Expenses, Debt, Left to Spend), computed from the ledger.
 *
 * Line ownership, so nothing is counted twice:
 *  - Bills own expense transactions tagged with `billId`.
 *  - Debts own expense transactions tagged with `debtId`.
 *  - Expense categories own every other expense (net of refunds).
 *  - Savings are goal contributions in the period (money earmarked, not spent).
 *  - Transfers never appear.
 */
import { addDays, dayInRange, inRange } from './dates';
import { balances, effectiveCategory, txIndex } from './ledger';
import type { Bill, Category, DateRange, Debt, Goal, ID, ISODate, Ledger, Minor, Transaction } from './types';

export interface PlanLine {
  id: ID;
  name: string;
  budget: Minor;
  actual: Minor;
  /** budget − actual (positive = room left / still to receive). */
  left: Minor;
  /** Due date inside this period, for bills and debts. */
  due?: ISODate;
  dueDay?: number;
  icon?: string;
}

export interface PlanSection {
  lines: PlanLine[];
  budget: Minor;
  actual: Minor;
}

export interface CashflowRow {
  key: 'start' | 'income' | 'savings' | 'spending' | 'debt' | 'left';
  label: string;
  budget: Minor;
  actual: Minor;
}

export interface MonthlyPlan {
  range: DateRange;
  startBalance: Minor;
  income: PlanSection;
  bills: PlanSection;
  savings: PlanSection;
  expenses: PlanSection;
  debts: PlanSection;
  cashflow: CashflowRow[];
  /**
   * Safe to spend for the rest of the period:
   * expected income (the larger of planned and received)
   * − everything already spent (bills, expenses, debt payments, savings)
   * − bills, debt payments and savings still planned but not yet made.
   */
  leftToSpend: Minor;
  /** Planned version of the same figure. */
  plannedLeft: Minor;
  /** Debt balances (principal − all payments to date). */
  debtRemaining: Map<ID, Minor>;
}

const section = (lines: PlanLine[]): PlanSection => ({
  lines,
  budget: lines.reduce((s, l) => s + l.budget, 0),
  actual: lines.reduce((s, l) => s + l.actual, 0),
});

export function debtRemaining(debt: Debt, ledger: Pick<Ledger, 'transactions'>, asOf?: ISODate): Minor {
  let paid = 0;
  for (const t of ledger.transactions) {
    if (t.debtId !== debt.id || t.type !== 'expense') continue;
    if (asOf && t.date > asOf) continue;
    paid += t.amount;
  }
  return Math.max(0, debt.principal - paid);
}

function billBudgetInRange(bill: Bill, range: DateRange): { budget: Minor; due?: ISODate } {
  // Count every scheduled occurrence that lands in the period (weekly bills repeat).
  if (!bill.active) return { budget: 0 };
  let d = bill.nextDue;
  // Walk backwards to cover the start of the period when nextDue has already moved on.
  const step = (x: ISODate, n: number) => {
    switch (bill.cadence) {
      case 'weekly':
        return addDays(x, 7 * n);
      default: {
        const months = bill.cadence === 'monthly' ? 1 : bill.cadence === 'quarterly' ? 3 : 12;
        const dt = new Date(+x.slice(0, 4), +x.slice(5, 7) - 1 + months * n, 1);
        const dim = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
        dt.setDate(Math.min(bill.anchorDay, dim));
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      }
    }
  };
  let guard = 0;
  while (d > range.from && guard++ < 600) d = step(d, -1);
  let count = 0;
  let due: ISODate | undefined;
  guard = 0;
  while (d <= range.to && guard++ < 600) {
    if (d >= range.from) {
      count++;
      due ??= d;
    }
    d = step(d, 1);
  }
  return { budget: bill.amount * count, due };
}

export function monthlyPlan(ledger: Ledger, range: DateRange): MonthlyPlan {
  const txs = ledger.transactions.filter((t) => inRange(t.date, range));
  const byId = txIndex(ledger.transactions);
  const budgetByCat = new Map(ledger.budgets.map((b) => [b.categoryId, b.amount]));
  const cats = ledger.categories;

  /* Income — every income category that has a budget or received money. */
  const incomeActual = new Map<ID, Minor>();
  let uncategorisedIncome = 0;
  for (const t of txs) {
    if (t.type !== 'income') continue;
    if (t.categoryId) incomeActual.set(t.categoryId, (incomeActual.get(t.categoryId) ?? 0) + t.amount);
    else uncategorisedIncome += t.amount;
  }
  const incomeLines: PlanLine[] = cats
    .filter((c) => c.kind === 'income' && (!c.archived || incomeActual.has(c.id)))
    .filter((c) => budgetByCat.has(c.id) || incomeActual.has(c.id))
    .map((c) => line(c, budgetByCat.get(c.id) ?? 0, incomeActual.get(c.id) ?? 0));
  if (uncategorisedIncome) incomeLines.push({ id: 'uncat-income', name: 'Other income', budget: 0, actual: uncategorisedIncome, left: -uncategorisedIncome });

  /* Bills — scheduled amount in period vs. tagged payments. */
  const billActual = new Map<ID, Minor>();
  for (const t of txs) if (t.billId && t.type === 'expense') billActual.set(t.billId, (billActual.get(t.billId) ?? 0) + t.amount);
  for (const t of txs) {
    // Refunds against a bill payment reduce that bill's actual.
    if (t.type === 'refund' && t.refundOf) {
      const o = byId.get(t.refundOf);
      if (o?.billId) billActual.set(o.billId, (billActual.get(o.billId) ?? 0) - t.amount);
    }
  }
  const billLines: PlanLine[] = ledger.bills
    .filter((b) => b.active || billActual.has(b.id))
    .map((b) => {
      const { budget, due } = billBudgetInRange(b, range);
      const actual = billActual.get(b.id) ?? 0;
      return { id: b.id, name: b.name, budget, actual, left: budget - actual, due, dueDay: b.anchorDay };
    })
    .sort((a, b) => (a.dueDay ?? 0) - (b.dueDay ?? 0));

  /* Debts — planned monthly payment vs. tagged payments. */
  const debtActual = new Map<ID, Minor>();
  for (const t of txs) if (t.debtId && t.type === 'expense') debtActual.set(t.debtId, (debtActual.get(t.debtId) ?? 0) + t.amount);
  const remaining = new Map<ID, Minor>();
  const debtLines: PlanLine[] = ledger.debts
    .filter((d) => d.active || debtActual.has(d.id))
    .map((d) => {
      remaining.set(d.id, debtRemaining(d, ledger));
      const left0 = debtRemaining(d, ledger, addDays(range.from, -1));
      const budget = d.active ? Math.min(d.monthlyPayment, left0) : 0;
      const actual = debtActual.get(d.id) ?? 0;
      return { id: d.id, name: d.name, budget, actual, left: budget - actual, due: dayInRange(range, d.dueDay), dueDay: d.dueDay };
    })
    .sort((a, b) => (a.dueDay ?? 0) - (b.dueDay ?? 0));

  /* Expenses — per category, excluding bill- and debt-owned transactions. */
  const expActual = new Map<ID | 'uncategorised', Minor>();
  for (const t of txs) {
    if (t.type === 'expense') {
      if (t.billId || t.debtId) continue;
      const c = t.categoryId ?? 'uncategorised';
      expActual.set(c, (expActual.get(c) ?? 0) + t.amount);
    } else if (t.type === 'refund') {
      const o = t.refundOf ? byId.get(t.refundOf) : undefined;
      if (o?.billId || o?.debtId) continue;
      const c = effectiveCategory(t, byId) ?? 'uncategorised';
      expActual.set(c, (expActual.get(c) ?? 0) - t.amount);
    }
  }
  const expenseLines: PlanLine[] = cats
    .filter((c) => c.kind === 'expense')
    .filter((c) => budgetByCat.has(c.id) || (expActual.get(c.id) ?? 0) !== 0)
    .map((c) => line(c, budgetByCat.get(c.id) ?? 0, expActual.get(c.id) ?? 0));
  const unc = expActual.get('uncategorised') ?? 0;
  if (unc) expenseLines.push({ id: 'uncat-expense', name: 'Uncategorised', budget: 0, actual: unc, left: -unc });
  expenseLines.sort((a, b) => b.budget - a.budget || b.actual - a.actual);

  /* Savings — goal plan vs. contributions in period. */
  const saveActual = new Map<ID, Minor>();
  for (const e of ledger.goalEntries) if (inRange(e.date, range)) saveActual.set(e.goalId, (saveActual.get(e.goalId) ?? 0) + e.amount);
  const savingLines: PlanLine[] = ledger.goals
    .filter((g: Goal) => !g.archived || saveActual.has(g.id))
    .map((g) => {
      const budget = g.monthlyPlan ?? 0;
      const actual = saveActual.get(g.id) ?? 0;
      return { id: g.id, name: g.name, budget, actual, left: budget - actual };
    });

  const income = section(incomeLines);
  const bills = section(billLines);
  const debts = section(debtLines);
  const expenses = section(expenseLines);
  const savings = section(savingLines);

  const startBalance = [...balances(ledger, addDays(range.from, -1)).values()].reduce((s, v) => s + v, 0);
  const spendBudget = bills.budget + expenses.budget;
  const spendActual = bills.actual + expenses.actual;
  const plannedLeft = income.budget - savings.budget - spendBudget - debts.budget;
  const actualLeft = income.actual - savings.actual - spendActual - debts.actual;

  const cashflow: CashflowRow[] = [
    { key: 'start', label: 'Start balance', budget: startBalance, actual: startBalance },
    { key: 'income', label: 'Income', budget: income.budget, actual: income.actual },
    { key: 'savings', label: 'Savings', budget: savings.budget, actual: savings.actual },
    { key: 'spending', label: 'Expenses & bills', budget: spendBudget, actual: spendActual },
    { key: 'debt', label: 'Debt', budget: debts.budget, actual: debts.actual },
    { key: 'left', label: 'Left', budget: plannedLeft, actual: actualLeft },
  ];

  return {
    range,
    startBalance,
    income,
    bills,
    savings,
    expenses,
    debts,
    cashflow,
    plannedLeft,
    leftToSpend:
      Math.max(income.budget, income.actual) -
      (spendActual + debts.actual + savings.actual) -
      (Math.max(0, bills.budget - bills.actual) + Math.max(0, debts.budget - debts.actual) + Math.max(0, savings.budget - savings.actual)),
    debtRemaining: remaining,
  };
}

function line(c: Category, budget: Minor, actual: Minor): PlanLine {
  return { id: c.id, name: c.name, budget, actual, left: budget - actual, icon: c.icon };
}

export type PlanSectionKey = 'income' | 'bills' | 'expenses' | 'debts';

/**
 * The transactions behind one plan line's Actual, using the same ownership rules as
 * `monthlyPlan`, so signed amounts (refunds negative) always sum to `line.actual`.
 */
export function lineTransactions(ledger: Pick<Ledger, 'transactions'>, range: DateRange, section: PlanSectionKey, lineId: ID): Transaction[] {
  const byId = txIndex(ledger.transactions);
  const uncat = lineId.startsWith('uncat');
  return ledger.transactions
    .filter((t) => {
      if (!inRange(t.date, range)) return false;
      const o = t.type === 'refund' && t.refundOf ? byId.get(t.refundOf) : undefined;
      switch (section) {
        case 'income':
          return t.type === 'income' && (uncat ? !t.categoryId : t.categoryId === lineId);
        case 'bills':
          return (t.type === 'expense' && t.billId === lineId) || (!!o && o.billId === lineId);
        case 'debts':
          return t.type === 'expense' && t.debtId === lineId;
        case 'expenses':
          if (t.type === 'expense') return !t.billId && !t.debtId && (uncat ? !t.categoryId : t.categoryId === lineId);
          if (t.type === 'refund') return !o?.billId && !o?.debtId && (effectiveCategory(t, byId) ?? 'uncat-expense') === (uncat ? 'uncat-expense' : lineId);
          return false;
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

/** Signed amount of a transaction inside a plan line (refunds reduce it). */
export const lineAmount = (t: Transaction): Minor => (t.type === 'refund' ? -t.amount : t.amount);

/**
 * Edit a line's Actual directly. Given the line's transactions (newest first, from
 * `lineTransactions`), returns the smallest change that makes them sum to `target`:
 *  - 0 removes them all;
 *  - lower shrinks/removes the newest purchases or receipts first;
 *  - higher adds the difference as one new transaction (`add`).
 * Balances follow because they are computed from the same transactions.
 */
export function adjustLineActual(txs: Transaction[], target: Minor): { update: { id: ID; amount: Minor }[]; remove: ID[]; add: Minor } {
  const current = txs.reduce((s, t) => s + lineAmount(t), 0);
  if (target <= 0) return { update: [], remove: txs.map((t) => t.id), add: 0 };
  if (target >= current) return { update: [], remove: [], add: target - current };
  let need = current - target;
  const update: { id: ID; amount: Minor }[] = [];
  const remove: ID[] = [];
  for (const t of txs) {
    if (need <= 0) break;
    if (t.type === 'refund') continue;
    if (t.amount <= need) {
      remove.push(t.id);
      need -= t.amount;
    } else {
      update.push({ id: t.id, amount: t.amount - need });
      need = 0;
    }
  }
  return { update, remove, add: 0 };
}
