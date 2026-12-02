/**
 * Tracking helpers for cash, bank and mobile-banking accounts:
 *  - balance checks (reconcile): compare what the app expects with what's really in the
 *    wallet/bank/app, and record the difference so forgotten spending is never lost;
 *  - account groups for "where your money is";
 *  - transfer fees (e.g. bKash/Nagad cash-out charges) as a linked expense.
 */
import { balances } from './ledger';
import type { Account, AccountType, ID, ISODate, Ledger, Minor, Transaction } from './types';

export type AccountGroup = 'cash' | 'bank' | 'mobile' | 'savings' | 'credit';

export const GROUP_OF: Record<AccountType, AccountGroup> = {
  cash: 'cash',
  bank: 'bank',
  bkash: 'mobile',
  nagad: 'mobile',
  rocket: 'mobile',
  savings: 'savings',
  credit: 'credit',
};

export const GROUP_LABEL: Record<AccountGroup, string> = {
  cash: 'Cash',
  bank: 'Bank',
  mobile: 'Mobile banking',
  savings: 'Savings',
  credit: 'Credit cards',
};

export const GROUP_ORDER: AccountGroup[] = ['cash', 'bank', 'mobile', 'savings', 'credit'];

export interface GroupTotal {
  group: AccountGroup;
  accounts: Account[];
  total: Minor;
}

/** Balances summed by group, in display order, skipping empty groups and archived accounts. */
export function groupTotals(ledger: Pick<Ledger, 'accounts' | 'transactions'>): GroupTotal[] {
  const bal = balances(ledger);
  return GROUP_ORDER.map((group) => {
    const accounts = ledger.accounts.filter((a) => !a.archived && GROUP_OF[a.type] === group).sort((a, b) => a.sort - b.sort);
    return { group, accounts, total: accounts.reduce((s, a) => s + (bal.get(a.id) ?? 0), 0) };
  }).filter((g) => g.accounts.length > 0);
}

export interface Reconciliation {
  accountId: ID;
  expected: Minor;
  actual: Minor;
  /** actual − expected. Negative = money went out unrecorded; positive = unrecorded money came in. */
  difference: Minor;
}

/**
 * Compare the recorded balance with the real one. For credit cards both values are
 * balances (negative while owing), so pass `-owed` as `actual`.
 */
export function reconcile(ledger: Pick<Ledger, 'accounts' | 'transactions'>, accountId: ID, actual: Minor, asOf?: ISODate): Reconciliation {
  const expected = balances(ledger, asOf).get(accountId) ?? 0;
  return { accountId, expected, actual, difference: actual - expected };
}

/**
 * Build the transaction that makes the recorded balance match reality.
 * Missing money becomes spending in the "Untracked" category (it really was spent);
 * extra money becomes income in "Untracked income". Returns null when balances already match.
 */
export function adjustmentFor(
  r: Reconciliation,
  opts: { id: ID; date: ISODate; stamp: string; expenseCategoryId: ID; incomeCategoryId: ID; note?: string },
): Transaction | null {
  if (r.difference === 0) return null;
  const spent = r.difference < 0;
  return {
    id: opts.id,
    type: spent ? 'expense' : 'income',
    amount: Math.abs(r.difference),
    accountId: r.accountId,
    categoryId: spent ? opts.expenseCategoryId : opts.incomeCategoryId,
    date: opts.date,
    description: opts.note?.trim() || (spent ? 'Untracked spending' : 'Untracked money in'),
    createdAt: opts.stamp,
    updatedAt: opts.stamp,
  };
}

/** Days since an account's balance was last checked, or null if never. */
export function daysSince(iso: string | undefined, now: ISODate): number | null {
  if (!iso) return null;
  const a = new Date(iso.slice(0, 10) + 'T00:00:00');
  const b = new Date(now + 'T00:00:00');
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86_400_000));
}

/** Cash-out / transfer fee as an expense from the source account, linked by description. */
export function transferFee(
  transfer: Pick<Transaction, 'accountId' | 'date' | 'description'>,
  fee: Minor,
  opts: { id: ID; stamp: string; categoryId: ID; toName?: string },
): Transaction | null {
  if (!fee || fee <= 0) return null;
  return {
    id: opts.id,
    type: 'expense',
    amount: fee,
    accountId: transfer.accountId,
    categoryId: opts.categoryId,
    date: transfer.date,
    description: `Fee${opts.toName ? ` · transfer to ${opts.toName}` : ''}`,
    createdAt: opts.stamp,
    updatedAt: opts.stamp,
  };
}

/** Typical BD cash-out charge suggestions (user can always edit). Rates per ৳1,000. */
export const CASHOUT_RATE: Partial<Record<AccountType, number>> = {
  bkash: 18.5, // ৳18.50 per ৳1,000 (agent cash-out, standard rate)
  nagad: 12.99,
  rocket: 18,
};

export function suggestedFee(from: AccountType, to: AccountType, amount: Minor): Minor {
  const rate = CASHOUT_RATE[from];
  if (!rate || to !== 'cash') return 0;
  return Math.round((amount * rate) / 1000);
}
