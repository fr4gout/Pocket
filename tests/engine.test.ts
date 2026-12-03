// Runs under Vitest (`npm test`) or plain Node (`node --import tsx --test tests/engine.test.ts`).
const { test } = (await import(process.env.VITEST ? 'vitest' : 'node:test')) as { test: (name: string, fn: () => void) => void };
import assert from 'node:assert/strict';
import {
  addMonths,
  balances,
  budgetStatuses,
  creditStatus,
  cycleRange,
  dueOccurrences,
  emptyLedger,
  formatMoney,
  formatTxAmount,
  groupIndian,
  mapImport,
  monthlyCommitment,
  monthlyPlan,
  lineTransactions,
  lineAmount,
  adjustLineActual,
  monthRange,
  netWorth,
  parseCsv,
  parseMoney,
  postDueBills,
  refundableRemaining,
  spendByCategory,
  summarize,
  toCsv,
  validateTransaction,
  reconcile,
  adjustmentFor,
  gapSummary,
  settleGap,
  afterCashOut,
  groupTotals,
  transferFee,
  suggestedFee,
  daysSince,
  type Ledger,
  type Transaction,
} from '../src/engine';

let n = 0;
const id = () => `id${++n}`;
const stamp = '2026-07-01T00:00:00Z';
const tx = (p: Partial<Transaction> & Pick<Transaction, 'type' | 'amount' | 'accountId' | 'date'>): Transaction => ({
  id: id(),
  description: '',
  createdAt: stamp,
  updatedAt: stamp,
  ...p,
});

function fixture(): Ledger {
  const l = emptyLedger();
  l.accounts = [
    { id: 'cash', name: 'Cash', type: 'cash', openingBalance: 500_00, archived: false, createdAt: stamp, sort: 0 },
    { id: 'bank', name: 'DBBL', type: 'bank', openingBalance: 20_000_00, archived: false, createdAt: stamp, sort: 1 },
    { id: 'card', name: 'City Visa', type: 'credit', openingBalance: 0, creditLimit: 50_000_00, archived: false, createdAt: stamp, sort: 2 },
  ];
  l.categories = [
    { id: 'salary', name: 'Salary', kind: 'income', icon: 'briefcase', archived: false },
    { id: 'food', name: 'Food', kind: 'expense', icon: 'food', archived: false },
    { id: 'rent', name: 'Rent', kind: 'expense', icon: 'home', archived: false },
    { id: 'shop', name: 'Shopping', kind: 'expense', icon: 'bag', archived: false },
  ];
  return l;
}

/* ── money ── */

test('parseMoney uses integer minor units', () => {
  assert.equal(parseMoney('1,50,000'), 150_000_00);
  assert.equal(parseMoney('৳ 2,000.75'), 2_000_75);
  assert.equal(parseMoney('0.1'), 10);
  assert.equal(parseMoney('19.99'), 19_99);
  assert.equal(parseMoney('-300'), -300_00);
  assert.equal(parseMoney('1.234'), null, 'rejects sub-paisa precision');
  assert.equal(parseMoney('1.230'), 1_23, 'allows trailing zeros');
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney(''), null);
  assert.equal(parseMoney('.'), null);
});

test('formatMoney groups the South Asian way', () => {
  assert.equal(groupIndian('10000000'), '1,00,00,000');
  assert.equal(formatMoney(150_000_00), '৳1,50,000');
  assert.equal(formatMoney(1_500_50), '৳1,500.50');
  assert.equal(formatMoney(-1_500_00), '−৳1,500');
  assert.equal(formatMoney(5_000_00, { plus: true }), '+৳5,000');
  assert.equal(formatMoney(1_25_00_000_00, { compact: true }), '৳1.3Cr');
  assert.equal(formatMoney(2_50_000_00, { compact: true }), '৳2.5L');
  assert.equal(formatTxAmount('transfer', 2_000_00), '↔ ৳2,000');
  assert.equal(formatTxAmount('expense', 1_500_00), '− ৳1,500');
});

/* ── dates ── */

test('addMonths keeps the anchor day through short months', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-02-28', 1, 31), '2026-03-31');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2026-11-15', 2), '2027-01-15');
});

test('cycleRange supports salary-day cycles', () => {
  assert.deepEqual(cycleRange('2026-07-10', 1), { from: '2026-07-01', to: '2026-07-31' });
  assert.deepEqual(cycleRange('2026-07-10', 25), { from: '2026-06-25', to: '2026-07-24' });
  assert.deepEqual(cycleRange('2026-07-25', 25), { from: '2026-07-25', to: '2026-08-24' });
  assert.deepEqual(cycleRange('2026-02-28', 31), { from: '2026-02-28', to: '2026-03-30' });
});

/* ── balances, transfers, cards ── */

test('transfers move money but are not income or expense', () => {
  const l = fixture();
  l.transactions = [
    tx({ type: 'income', amount: 30_000_00, accountId: 'bank', categoryId: 'salary', date: '2026-07-01' }),
    tx({ type: 'transfer', amount: 2_000_00, accountId: 'bank', toAccountId: 'cash', date: '2026-07-02' }),
    tx({ type: 'expense', amount: 300_00, accountId: 'cash', categoryId: 'food', date: '2026-07-03' }),
  ];
  const b = balances(l);
  assert.equal(b.get('bank'), 48_000_00);
  assert.equal(b.get('cash'), 2_200_00);
  const s = summarize(l.transactions, monthRange('2026-07-01'));
  assert.equal(s.income, 30_000_00);
  assert.equal(s.expense, 300_00);
  assert.equal(s.net, 29_700_00);
  assert.equal(netWorth(l).net, 500_00 + 20_000_00 + 30_000_00 - 300_00);
});

test('credit card purchases create debt; repayments are transfers', () => {
  const l = fixture();
  l.transactions = [
    tx({ type: 'expense', amount: 12_000_00, accountId: 'card', categoryId: 'shop', date: '2026-07-05' }),
    tx({ type: 'transfer', amount: 5_000_00, accountId: 'bank', toAccountId: 'card', date: '2026-07-20' }),
  ];
  const b = balances(l);
  assert.equal(b.get('card'), -7_000_00);
  assert.equal(b.get('bank'), 15_000_00);
  const cs = creditStatus(l.accounts[2], b.get('card')!);
  assert.equal(cs.owed, 7_000_00);
  assert.equal(cs.available, 43_000_00);
  const s = summarize(l.transactions, monthRange('2026-07-01'));
  assert.equal(s.expense, 12_000_00, 'purchase counts once, repayment not at all');
  const nw = netWorth(l);
  assert.equal(nw.liabilities, 7_000_00);
  assert.equal(nw.net, 500_00 + 15_000_00 - 7_000_00);
});

/* ── refunds ── */

test('refunds reduce category spending and are capped at the original', () => {
  const l = fixture();
  const buy = tx({ type: 'expense', amount: 4_000_00, accountId: 'card', categoryId: 'shop', date: '2026-07-05' });
  const ref = tx({ type: 'refund', amount: 1_500_00, accountId: 'card', refundOf: buy.id, date: '2026-07-09' });
  l.transactions = [buy, ref];
  const spend = spendByCategory(l.transactions, monthRange('2026-07-01'));
  assert.equal(spend.get('shop'), 2_500_00);
  const s = summarize(l.transactions, monthRange('2026-07-01'));
  assert.equal(s.income, 0, 'refund is not income');
  assert.equal(s.expense, 2_500_00);
  assert.equal(balances(l).get('card'), -2_500_00);
  assert.equal(refundableRemaining(buy, l.transactions), 2_500_00);
  const errs = validateTransaction(
    { type: 'refund', amount: 3_000_00, accountId: 'card', refundOf: buy.id, date: '2026-07-10', description: '' },
    l,
  );
  assert.ok(errs.amount, 'over-refund rejected');
  const editOk = validateTransaction({ ...ref, amount: 4_000_00 }, l);
  assert.equal(editOk.amount, undefined, 'editing a refund excludes itself from the cap');
});

test('validation catches bad transfers and category kind mismatches', () => {
  const l = fixture();
  const e1 = validateTransaction({ type: 'transfer', amount: 1, accountId: 'bank', toAccountId: 'bank', date: '2026-07-01', description: '' }, l);
  assert.ok(e1.toAccountId);
  const e2 = validateTransaction({ type: 'expense', amount: 1, accountId: 'bank', categoryId: 'salary', date: '2026-07-01', description: '' }, l);
  assert.ok(e2.categoryId);
  const e3 = validateTransaction({ type: 'expense', amount: 0, accountId: 'bank', date: '2026-07-01', description: '' }, l);
  assert.ok(e3.amount);
});

/* ── budgets ── */

test('budget status tracks spending, pace and overspend', () => {
  const l = fixture();
  l.budgets = [{ id: 'b1', categoryId: 'food', amount: 3_000_00 }];
  l.transactions = [
    tx({ type: 'expense', amount: 2_700_00, accountId: 'cash', categoryId: 'food', date: '2026-07-10' }),
  ];
  const [s] = budgetStatuses(l.budgets, l.transactions, monthRange('2026-07-01'), '2026-07-15');
  assert.equal(s.spent, 2_700_00);
  assert.equal(s.remaining, 300_00);
  assert.equal(s.state, 'near');
  assert.ok(s.pace > 1.5);
  l.transactions.push(tx({ type: 'expense', amount: 500_00, accountId: 'cash', categoryId: 'food', date: '2026-07-16' }));
  const [s2] = budgetStatuses(l.budgets, l.transactions, monthRange('2026-07-01'), '2026-07-16');
  assert.equal(s2.state, 'over');
  assert.equal(s2.remaining, -200_00);
});

/* ── recurring ── */

test('auto-post bills are idempotent and month-end safe', () => {
  const bill = {
    id: 'rent', name: 'House Rent', kind: 'bill' as const, amount: 2_500_00, accountId: 'bank', categoryId: 'rent',
    cadence: 'monthly' as const, anchorDay: 31, nextDue: '2026-01-31', autoPost: true, active: true,
  };
  assert.deepEqual(dueOccurrences(bill, '2026-04-01'), ['2026-01-31', '2026-02-28', '2026-03-31']);
  const r1 = postDueBills([bill], '2026-04-01', id, stamp);
  assert.equal(r1.transactions.length, 3);
  assert.equal(r1.bills[0].nextDue, '2026-04-30');
  const r2 = postDueBills(r1.bills, '2026-04-01', id, stamp);
  assert.equal(r2.transactions.length, 0, 'running again posts nothing');
  assert.equal(monthlyCommitment([bill, { ...bill, id: 'x', cadence: 'yearly', amount: 12_000_00 }]), 3_500_00);
});

/* ── CSV ── */

test('CSV round-trips, guards formulas, and flags duplicates', () => {
  const l = fixture();
  l.transactions = [
    tx({ type: 'expense', amount: 1_234_50, accountId: 'cash', categoryId: 'food', date: '2026-07-03', description: 'Lunch, "Star" hotel' }),
    tx({ type: 'expense', amount: 10_00, accountId: 'cash', categoryId: 'food', date: '2026-07-04', description: '=HYPERLINK("x")' }),
  ];
  const csv = toCsv(l.transactions, l);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'formula neutralised');
  const rows = parseCsv(csv);
  assert.equal(rows.length, 3);
  assert.equal(rows[1][6], 'Lunch, "Star" hotel');
  const mapped = mapImport(rows.slice(0, 2), l);
  assert.equal(mapped[0].duplicate, true, 'existing transaction detected');
  const fresh = mapImport(parseCsv('date,amount,description\n05/07/2026,-250,Rickshaw\n05/07/2026,-250,Rickshaw\n31/02/2026,10,bad'), l);
  assert.equal(fresh[0].draft?.type, 'expense');
  assert.equal(fresh[0].draft?.amount, 250_00);
  assert.equal(fresh[0].draft?.date, '2026-07-05');
  assert.equal(fresh[1].duplicate, true, 'in-file duplicate detected');
  assert.ok(fresh[2].error, 'invalid date rejected');
});

/* ── Monthly Plan ── */

test('monthly plan mirrors the budget sheet without double counting', () => {
  const l = fixture();
  l.categories.push({ id: 'bonus', name: 'Bonus', kind: 'income', icon: 'star', archived: false });
  l.budgets = [
    { id: 'bi', categoryId: 'salary', amount: 21_000_00 },
    { id: 'bb', categoryId: 'bonus', amount: 1_000_00 },
    { id: 'bf', categoryId: 'food', amount: 2_500_00 },
  ];
  l.bills = [
    { id: 'rentbill', name: 'House Rent', kind: 'bill', amount: 2_500_00, accountId: 'bank', categoryId: 'rent', cadence: 'monthly', anchorDay: 7, nextDue: '2026-07-07', autoPost: false, active: true },
    { id: 'net', name: 'Internet', kind: 'bill', amount: 1_000_00, accountId: 'bank', categoryId: 'rent', cadence: 'monthly', anchorDay: 8, nextDue: '2026-08-08', autoPost: false, active: true },
  ];
  l.goals = [{ id: 'laptop', name: 'Laptop', target: 80_000_00, monthlyPlan: 2_000_00, createdAt: stamp, archived: false }];
  l.goalEntries = [{ id: 'g1', goalId: 'laptop', amount: 1_500_00, date: '2026-07-02' }];
  l.debts = [{ id: 'loan', name: 'Loan from Rafi', principal: 10_000_00, monthlyPayment: 2_000_00, dueDay: 10, active: true, createdAt: stamp }];
  l.transactions = [
    tx({ type: 'income', amount: 21_000_00, accountId: 'bank', categoryId: 'salary', date: '2026-07-01' }),
    tx({ type: 'expense', amount: 2_500_00, accountId: 'bank', categoryId: 'rent', billId: 'rentbill', date: '2026-07-07' }),
    tx({ type: 'expense', amount: 900_00, accountId: 'cash', categoryId: 'food', date: '2026-07-04' }),
    tx({ type: 'expense', amount: 2_000_00, accountId: 'bank', debtId: 'loan', date: '2026-07-10' }),
    tx({ type: 'transfer', amount: 1_000_00, accountId: 'bank', toAccountId: 'cash', date: '2026-07-11' }),
    tx({ type: 'expense', amount: 100_00, accountId: 'cash', categoryId: 'food', date: '2026-06-30' }),
  ];
  const p = monthlyPlan(l, monthRange('2026-07-01'));
  assert.equal(p.startBalance, 500_00 + 20_000_00 - 100_00);
  assert.equal(p.income.budget, 22_000_00);
  assert.equal(p.income.actual, 21_000_00);
  // Internet's next due is in August but its monthly schedule still lands on 8 July.
  assert.equal(p.bills.budget, 3_500_00);
  assert.equal(p.bills.actual, 2_500_00);
  assert.equal(p.bills.lines[0].due, '2026-07-07');
  assert.equal(p.expenses.actual, 900_00, 'bill and debt payments not counted as category spending');
  assert.equal(p.expenses.lines.find((x) => x.id === 'food')?.left, 1_600_00);
  assert.equal(p.expenses.lines.find((x) => x.id === 'rent'), undefined, 'rent paid only via bill');
  assert.equal(p.debts.actual, 2_000_00);
  assert.equal(p.debts.lines[0].due, '2026-07-10');
  assert.equal(p.debtRemaining.get('loan'), 8_000_00);
  assert.equal(p.savings.budget, 2_000_00);
  assert.equal(p.savings.actual, 1_500_00);
  const left = p.cashflow.find((r) => r.key === 'left')!;
  assert.equal(left.budget, 22_000_00 - 2_000_00 - (3_500_00 + 2_500_00) - 2_000_00);
  assert.equal(left.actual, 21_000_00 - 1_500_00 - (2_500_00 + 900_00) - 2_000_00);
  // Safe to spend: expected income 22,000 − spent (2,500 + 900 + 2,000 + 1,500) − still due (Internet 1,000 + savings 500)
  assert.equal(p.leftToSpend, 22_000_00 - (2_500_00 + 900_00 + 2_000_00 + 1_500_00) - (1_000_00 + 0 + 500_00));
  // Every line's listed transactions add up to its Actual, so editing them keeps the plan in sync.
  l.transactions.push(
    tx({ type: 'income', amount: 300_00, accountId: 'cash', date: '2026-07-03' }),
    tx({ type: 'expense', amount: 50_00, accountId: 'cash', date: '2026-07-05' }),
  );
  const food = l.transactions.find((t) => t.categoryId === 'food' && t.date === '2026-07-04')!;
  l.transactions.push(tx({ type: 'refund', amount: 200_00, accountId: 'cash', refundOf: food.id, date: '2026-07-06' }));
  const p2 = monthlyPlan(l, monthRange('2026-07-01'));
  for (const key of ['income', 'bills', 'expenses', 'debts'] as const)
    for (const ln of p2[key].lines) {
      const sum = lineTransactions(l, p2.range, key, ln.id).reduce((s, t) => s + lineAmount(t), 0);
      assert.equal(sum, ln.actual, `${key}/${ln.name}`);
    }
});

test('monthly plan respects custom cycle start day', () => {
  const l = fixture();
  l.transactions = [
    tx({ type: 'income', amount: 1_000_00, accountId: 'bank', categoryId: 'salary', date: '2026-06-25' }),
    tx({ type: 'income', amount: 9_00, accountId: 'bank', categoryId: 'salary', date: '2026-06-24' }),
  ];
  const p = monthlyPlan(l, cycleRange('2026-07-01', 25));
  assert.equal(p.income.actual, 1_000_00);
  assert.equal(p.startBalance, 20_500_00 + 9_00);
});

/* ── tracking: balance checks, groups, fees ── */

test('balance check records forgotten spending and untracked money', () => {
  const l = fixture();
  l.transactions = [tx({ type: 'expense', amount: 100_00, accountId: 'cash', categoryId: 'food', date: '2026-07-02' })];
  // Wallet should hold 400 but really holds 250 → 150 spent and forgotten.
  const r = reconcile(l, 'cash', 250_00);
  assert.equal(r.expected, 400_00);
  assert.equal(r.difference, -150_00);
  const adj = adjustmentFor(r, { id: 'a1', date: '2026-07-05', stamp, expenseCategoryId: 'untracked', incomeCategoryId: 'untrackedIn' })!;
  assert.equal(adj.type, 'expense');
  assert.equal(adj.amount, 150_00);
  assert.equal(adj.categoryId, 'untracked');
  l.transactions.push(adj);
  assert.equal(balances(l).get('cash'), 250_00, 'balance now matches reality');
  assert.equal(summarize(l.transactions, { from: '2026-07-01', to: '2026-07-31' }).expense, 250_00, 'counted as spending');

  // Extra money found in the bank becomes income.
  const up = adjustmentFor(reconcile(l, 'bank', 20_300_00), { id: 'a2', date: '2026-07-05', stamp, expenseCategoryId: 'untracked', incomeCategoryId: 'untrackedIn' })!;
  assert.equal(up.type, 'income');
  assert.equal(up.amount, 300_00);
  assert.equal(adjustmentFor(reconcile(l, 'cash', 250_00), { id: 'a3', date: '2026-07-05', stamp, expenseCategoryId: 'x', incomeCategoryId: 'y' }), null);

  // Credit card: user owes 1,200 but the app thinks 1,000 → 200 untracked card spending.
  l.transactions.push(tx({ type: 'expense', amount: 1_000_00, accountId: 'card', categoryId: 'shop', date: '2026-07-03' }));
  const c = reconcile(l, 'card', -1_200_00);
  assert.equal(c.difference, -200_00);
  // Future-dated transactions are ignored when checking as of today.
  l.transactions.push(tx({ type: 'expense', amount: 50_00, accountId: 'cash', categoryId: 'food', date: '2026-08-01' }));
  assert.equal(reconcile(l, 'cash', 250_00, '2026-07-05').difference, 0);
});

test('reconcile: one total gap, wrong-account money moved, the rest in Extra', () => {
  const l = fixture();
  l.categories.push({ id: 'extra', name: 'Extra', kind: 'expense', icon: 'dots', archived: false });
  l.categories.push({ id: 'inc', name: 'Untracked income', kind: 'income', icon: 'untracked', archived: false });
  const july = { from: '2026-07-01', to: '2026-07-31' };
  let n = 0;
  const opts = { date: '2026-07-05', stamp, uid: () => `s${++n}`, extraCategoryId: 'extra', incomeCategoryId: 'inc', leftover: 'extra' as const };

  // Cash 500 → really 200 (−300); bank 20,000 → really 20,100 (+100). Total gap −200.
  const g = gapSummary(l, new Map([['cash', 200_00], ['bank', 20_100_00]]), '2026-07-05');
  assert.equal(g.expected, 20_500_00);
  assert.equal(g.actual, 20_300_00);
  assert.equal(g.gap, -200_00);
  assert.equal(g.misplaced, 100_00);

  const txs = settleGap(g.rows, opts);
  assert.equal(txs.length, 2);
  assert.deepEqual([txs[0].type, txs[0].amount, txs[0].accountId, txs[0].toAccountId], ['transfer', 100_00, 'cash', 'bank']);
  assert.deepEqual([txs[1].type, txs[1].amount, txs[1].accountId, txs[1].categoryId], ['expense', 200_00, 'cash', 'extra']);
  for (const t of txs) assert.deepEqual(validateTransaction(t, l), {}, `${t.type} is valid`);
  l.transactions.push(...txs);
  assert.equal(balances(l).get('cash'), 200_00);
  assert.equal(balances(l).get('bank'), 20_100_00);
  const s = summarize(l.transactions, july);
  assert.equal(s.expense, 200_00, 'only the true gap is spending');
  assert.equal(s.income, 0, 'nothing invented as income');
  assert.equal(gapSummary(l, new Map([['cash', 200_00], ['bank', 20_100_00]])).gap, 0);

  // More money than recorded: comes off Extra (sheet-style minus line), never income.
  const up = settleGap(gapSummary(l, new Map([['cash', 250_00]])).rows, opts);
  assert.deepEqual([up[0].type, up[0].amount, up[0].categoryId], ['refund', 50_00, 'extra']);
  assert.deepEqual(validateTransaction(up[0], l), {});
  l.transactions.push(...up);
  assert.equal(spendByCategory(l.transactions, july).get('extra'), 150_00, 'Extra reduced');
  assert.equal(summarize(l.transactions, july).income, 0);
  assert.equal(monthlyPlan(l, july).expenses.lines.find((x) => x.id === 'extra')!.actual, 150_00, 'plan Extra line follows');

  // …or as income when chosen.
  const inc = settleGap(gapSummary(l, new Map([['cash', 260_00]])).rows, { ...opts, leftover: 'income' });
  assert.deepEqual([inc[0].type, inc[0].amount, inc[0].categoryId], ['income', 10_00, 'inc']);

  // Mixed directions that cancel exactly: only a transfer, totals untouched.
  const mixed = settleGap(gapSummary(l, new Map([['cash', 150_00], ['bank', 20_200_00]])).rows, opts);
  assert.deepEqual(mixed.map((t) => t.type), ['transfer']);
  // Credit card owes more than recorded → Extra spending on the card.
  const card = settleGap(gapSummary(l, new Map([['card', -300_00]])).rows, opts);
  assert.deepEqual([card[0].type, card[0].accountId, card[0].amount], ['expense', 'card', 300_00]);
  // Nothing to do when everything matches.
  assert.equal(settleGap(gapSummary(l, new Map([['cash', 250_00]])).rows, opts).length, 0);

  // bKash counted in cash terms after the 1.85% agent charge; other accounts unchanged.
  assert.equal(afterCashOut('bkash', 1_000_00), 981_50);
  assert.equal(afterCashOut('cash', 1_000_00), 1_000_00);
  assert.equal(afterCashOut('bkash', -5_00), -5_00);
});

test('account groups, transfer fees and check age', () => {
  const l = fixture();
  l.accounts.push({ id: 'bk', name: 'bKash', type: 'bkash', openingBalance: 2_000_00, archived: false, createdAt: stamp, sort: 3 });
  l.accounts.push({ id: 'ng', name: 'Nagad', type: 'nagad', openingBalance: 500_00, archived: false, createdAt: stamp, sort: 4 });
  l.accounts.push({ id: 'old', name: 'Old', type: 'bkash', openingBalance: 9_00, archived: true, createdAt: stamp, sort: 5 });
  const g = groupTotals(l);
  assert.deepEqual(g.map((x) => x.group), ['cash', 'bank', 'mobile', 'credit']);
  assert.equal(g.find((x) => x.group === 'mobile')!.total, 2_500_00);
  assert.equal(suggestedFee('bkash', 'cash', 1_000_00), 18_50);
  assert.equal(suggestedFee('bkash', 'bank', 1_000_00), 0);
  const fee = transferFee({ accountId: 'bk', date: '2026-07-04', description: '' }, 18_50, { id: 'f', stamp, categoryId: 'fees', toName: 'Cash' })!;
  assert.equal(fee.type, 'expense');
  assert.equal(fee.accountId, 'bk');
  assert.equal(transferFee({ accountId: 'bk', date: '2026-07-04', description: '' }, 0, { id: 'f', stamp, categoryId: 'fees' }), null);
  assert.equal(daysSince('2026-07-01T10:00:00Z', '2026-07-08'), 7);
  assert.equal(daysSince(undefined, '2026-07-08'), null);
});

test('editing a plan line Actual changes the fewest transactions', () => {
  const a = tx({ type: 'income', amount: 500_00, accountId: 'bank', date: '2026-07-05' });
  const b = tx({ type: 'income', amount: 300_00, accountId: 'bank', date: '2026-07-02' });
  const newestFirst = [a, b];
  assert.deepEqual(adjustLineActual(newestFirst, 0), { update: [], remove: [a.id, b.id], add: 0 });
  assert.deepEqual(adjustLineActual(newestFirst, 1_000_00), { update: [], remove: [], add: 200_00 });
  assert.deepEqual(adjustLineActual(newestFirst, 600_00), { update: [{ id: a.id, amount: 300_00 }], remove: [], add: 0 });
  assert.deepEqual(adjustLineActual(newestFirst, 200_00), { update: [{ id: b.id, amount: 200_00 }], remove: [a.id], add: 0 });
  assert.deepEqual(adjustLineActual([], 50_00), { update: [], remove: [], add: 50_00 });
});
