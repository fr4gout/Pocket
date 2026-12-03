/** Zod contracts for anything that enters from outside: backups and imported rows. */
import { z } from 'zod';

const id = z.string().min(1).max(64);
const minor = z.number().int().refine(Number.isSafeInteger, 'Amount out of range');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const AccountZ = z.object({
  id,
  name: z.string().min(1).max(60),
  type: z.enum(['cash', 'bank', 'bkash', 'nagad', 'rocket', 'savings', 'credit']),
  openingBalance: minor,
  creditLimit: minor.optional(),
  label: z.string().max(30).optional(),
  archived: z.boolean(),
  createdAt: z.string(),
  sort: z.number().int(),
});

export const CategoryZ = z.object({ id, name: z.string().min(1).max(60), kind: z.enum(['income', 'expense']), icon: z.string().max(30), archived: z.boolean() });

export const TransactionZ = z.object({
  id,
  type: z.enum(['income', 'expense', 'transfer', 'refund']),
  amount: minor.refine((v) => v > 0, 'Amount must be positive'),
  accountId: id.optional(),
  toAccountId: id.optional(),
  categoryId: id.optional(),
  date,
  description: z.string().max(140),
  merchant: z.string().max(80).optional(),
  receipt: z.object({ name: z.string().max(200), mime: z.string().max(100), dataUrl: z.string().max(4_000_000) }).optional(),
  refundOf: id.optional(),
  billId: id.optional(),
  debtId: id.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const BudgetZ = z.object({ id, categoryId: id, amount: minor });
export const BillZ = z.object({
  id,
  name: z.string().min(1).max(60),
  kind: z.enum(['bill', 'subscription']),
  amount: minor,
  accountId: id,
  categoryId: id,
  cadence: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']),
  anchorDay: z.number().int().min(1).max(31),
  nextDue: date,
  autoPost: z.boolean(),
  active: z.boolean(),
});
export const GoalZ = z.object({ id, name: z.string().min(1).max(60), target: minor, deadline: date.optional(), monthlyPlan: minor.optional(), createdAt: z.string(), archived: z.boolean() });
export const GoalEntryZ = z.object({ id, goalId: id, amount: minor, date, note: z.string().max(80).optional() });
export const DebtZ = z.object({ id, name: z.string().min(1).max(60), lender: z.string().max(60).optional(), principal: minor, monthlyPayment: minor, dueDay: z.number().int().min(1).max(31), active: z.boolean(), createdAt: z.string() });

export const SettingsZ = z
  .object({
    name: z.string().max(40),
    theme: z.enum(['dark', 'light', 'system']),
    effects: z.enum(['auto', 'full', 'reduced']),
    motion: z.enum(['system', 'reduced']),
    palette: z.enum(['mono', 'muted', 'apple', 'vivid']),
    cycleStartDay: z.number().int().min(1).max(28),
    lockEnabled: z.boolean(),
    biometric: z.boolean(),
    lockAfter: z.number().int().min(0).max(60),
    hideAmounts: z.boolean(),
    sidebar: z.enum(['expanded', 'compact']).optional(),
    onboarded: z.boolean(),
    lastBackupAt: z.string().optional(),
    checkedAt: z.record(z.string().max(64), z.string().max(40)).optional(),
    checkSnoozedUntil: z.string().max(10).optional(),
  })
  .partial();

export const SnapshotZ = z
  .object({
    version: z.literal(1),
    ledger: z.object({
      accounts: z.array(AccountZ),
      categories: z.array(CategoryZ),
      transactions: z.array(TransactionZ),
      budgets: z.array(BudgetZ),
      bills: z.array(BillZ),
      goals: z.array(GoalZ),
      goalEntries: z.array(GoalEntryZ),
      debts: z.array(DebtZ).default([]),
    }),
    settings: SettingsZ,
  })
  .superRefine((s, ctx) => {
    // Referential integrity — same guarantees the SQLite foreign keys give.
    const acc = new Set(s.ledger.accounts.map((a) => a.id));
    const cat = new Set(s.ledger.categories.map((c) => c.id));
    const tx = new Set(s.ledger.transactions.map((t) => t.id));
    const bills = new Set(s.ledger.bills.map((b) => b.id));
    const debts = new Set(s.ledger.debts.map((d) => d.id));
    const goals = new Set(s.ledger.goals.map((g) => g.id));
    const bad = (msg: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg });
    for (const t of s.ledger.transactions) {
      if ((t.accountId && !acc.has(t.accountId)) || (t.toAccountId && !acc.has(t.toAccountId))) bad(`Transaction ${t.id} references a missing account`);
      if (!t.accountId && (t.type === 'transfer' || t.type === 'refund')) bad(`Transaction ${t.id} needs an account`);
      if (t.categoryId && !cat.has(t.categoryId)) bad(`Transaction ${t.id} references a missing category`);
      if (t.refundOf && !tx.has(t.refundOf)) bad(`Refund ${t.id} references a missing purchase`);
      if (t.billId && !bills.has(t.billId)) bad(`Transaction ${t.id} references a missing bill`);
      if (t.debtId && !debts.has(t.debtId)) bad(`Transaction ${t.id} references a missing debt`);
    }
    for (const b of s.ledger.budgets) if (!cat.has(b.categoryId)) bad(`Budget ${b.id} references a missing category`);
    for (const b of s.ledger.bills) if (!acc.has(b.accountId) || !cat.has(b.categoryId)) bad(`Bill ${b.name} references a missing account or category`);
    for (const e of s.ledger.goalEntries) if (!goals.has(e.goalId)) bad(`Goal entry ${e.id} references a missing goal`);
  });
