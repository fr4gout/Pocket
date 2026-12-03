/**
 * POCKET domain types.
 *
 * Every monetary value is an integer number of minor units (paisa for BDT).
 * Floats never enter the engine; parsing and formatting are the only places
 * where a decimal string is converted.
 */

export type Minor = number;
export type ISODate = string; // YYYY-MM-DD, local calendar date
export type ID = string;

export type AccountType =
  | 'cash'
  | 'bank'
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'savings'
  | 'credit';

export interface Account {
  id: ID;
  name: string;
  type: AccountType;
  /** Balance on the day tracking started. Negative for a card that already carries debt. */
  openingBalance: Minor;
  /** Only for credit cards. */
  creditLimit?: Minor;
  /** Last 4 digits or a nickname. Never a full number. */
  label?: string;
  archived: boolean;
  createdAt: string;
  sort: number;
}

export type CategoryKind = 'income' | 'expense';

export interface Category {
  id: ID;
  name: string;
  kind: CategoryKind;
  icon: string;
  archived: boolean;
}

/**
 * income   – money arrives in `accountId`
 * expense  – money leaves `accountId` (on a credit card this increases debt)
 * transfer – money moves from `accountId` to `toAccountId`; never income/expense.
 *            A card repayment is a transfer from a bank/wallet to the card.
 * refund   – money returns to `accountId` against an earlier expense (`refundOf`).
 *            Reduces spending; is not income.
 */
export type TxType = 'income' | 'expense' | 'transfer' | 'refund';

export interface Receipt {
  name: string;
  mime: string;
  dataUrl: string;
}

export interface Transaction {
  id: ID;
  type: TxType;
  /** Always positive. Direction comes from `type`. */
  amount: Minor;
  /** Optional for income/expense: none means "not from a tracked account" (counts in plan/reports, moves no balance). */
  accountId?: ID;
  toAccountId?: ID;
  categoryId?: ID;
  date: ISODate;
  description: string;
  merchant?: string;
  receipt?: Receipt;
  refundOf?: ID;
  billId?: ID;
  /** Set when this expense is a payment towards a tracked debt. */
  debtId?: ID;
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: ID;
  categoryId: ID;
  /** Monthly limit. */
  amount: Minor;
}

export type Cadence = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Bill {
  id: ID;
  name: string;
  kind: 'bill' | 'subscription';
  amount: Minor;
  accountId: ID;
  categoryId: ID;
  cadence: Cadence;
  /** Day of month the bill is anchored to (keeps 31st bills on month-end). */
  anchorDay: number;
  nextDue: ISODate;
  /** If true, due occurrences are posted as transactions automatically. */
  autoPost: boolean;
  active: boolean;
}

export interface Goal {
  id: ID;
  name: string;
  target: Minor;
  deadline?: ISODate;
  /** Planned contribution per month (Monthly Plan → Savings). */
  monthlyPlan?: Minor;
  createdAt: string;
  archived: boolean;
}

/** A loan or informal debt the user is paying back (not a credit card account). */
export interface Debt {
  id: ID;
  name: string;
  lender?: string;
  /** Amount owed when tracking started. */
  principal: Minor;
  /** Planned payment per month. */
  monthlyPayment: Minor;
  /** Day of month the payment is due (1–31). */
  dueDay: number;
  active: boolean;
  createdAt: string;
}

export interface GoalEntry {
  id: ID;
  goalId: ID;
  amount: Minor; // negative for a withdrawal
  date: ISODate;
  note?: string;
}

export interface Ledger {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  bills: Bill[];
  goals: Goal[];
  goalEntries: GoalEntry[];
  debts: Debt[];
}

export interface DateRange {
  from: ISODate; // inclusive
  to: ISODate; // inclusive
}

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  cash: 'Cash',
  bank: 'Bank',
  bkash: 'bKash',
  nagad: 'Nagad',
  rocket: 'Rocket',
  savings: 'Savings',
  credit: 'Credit card',
};

export const emptyLedger = (): Ledger => ({
  accounts: [],
  categories: [],
  transactions: [],
  budgets: [],
  bills: [],
  goals: [],
  goalEntries: [],
  debts: [],
});
