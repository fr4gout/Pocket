/**
 * Monthly Plan — the user's budget sheet, rebuilt as a live screen.
 * Budget column is editable in place; Actual column is computed from transactions.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CURRENCY, adjustLineActual, fmtCycle, fmtDate, lineAmount, lineTransactions, monthlyPlan, sortTx, today, type Transaction, type Minor, type PlanLine, type PlanSection, type PlanSectionKey } from '../engine';
import { commit, del, now, put, uid, useApp } from '../data/store';
import { openTxForm, usePeriod } from '../data/ui';
import { useIsMobile } from '../lib/hooks';
import { Icon } from '../ui/icons';
import { Menu, Sheet, useConfirm, useMenu, type MenuItem } from '../ui/overlay';
import { Button, Cur, Field, IconButton, Money, MoneyInput, NativeSelect, PageHeader, Progress, TextInput, cx, useHidden } from '../ui/primitives';
import { BillSheet } from './Bills';
import { DebtSheet } from './Bills';
import { GoalSheet } from './Goals';
import { PeriodSwitch } from './Shell';
import { TxRow } from './Transactions';

type SectionKey = 'income' | 'bills' | 'savings' | 'expenses' | 'debts';

export function Plan() {
  const ledger = useApp((s) => s.ledger);
  const startDay = useApp((s) => s.settings.cycleStartDay);
  const mobile = useIsMobile();
  const { range } = usePeriod();
  const plan = useMemo(() => monthlyPlan(ledger, range), [ledger, range]);
  const [addLine, setAddLine] = useState<'income' | 'expenses' | null>(null);
  const [billSheet, setBillSheet] = useState<{ open: boolean; id?: string }>({ open: false });
  const [debtSheet, setDebtSheet] = useState<{ open: boolean; id?: string }>({ open: false });
  const [goalSheet, setGoalSheet] = useState<{ open: boolean; id?: string }>({ open: false });
  const [lineSheet, setLineSheet] = useState<{ section: PlanSectionKey; id: string } | null>(null);
  const confirm = useConfirm();

  const budgetFor = (categoryId: string) => ledger.budgets.find((b) => b.categoryId === categoryId);

  const setBudget = async (section: SectionKey, line: PlanLine, amount: Minor) => {
    if (section === 'income' || section === 'expenses') {
      if (line.id.startsWith('uncat')) return;
      const b = budgetFor(line.id);
      await commit([put('budgets', b ? { ...b, amount } : { id: uid(), categoryId: line.id, amount })]);
    } else if (section === 'bills') {
      const b = ledger.bills.find((x) => x.id === line.id);
      if (b) await commit([put('bills', { ...b, amount })]);
    } else if (section === 'savings') {
      const g = ledger.goals.find((x) => x.id === line.id);
      if (g) await commit([put('goals', { ...g, monthlyPlan: amount })]);
    } else if (section === 'debts') {
      const d = ledger.debts.find((x) => x.id === line.id);
      if (d) await commit([put('debts', { ...d, monthlyPayment: amount })]);
    }
  };

  const recordActual = (section: SectionKey, line: PlanLine) => {
    if (section === 'income') openTxForm({ type: 'income', categoryId: line.id.startsWith('uncat') ? undefined : line.id });
    else if (section === 'expenses') openTxForm({ type: 'expense', categoryId: line.id.startsWith('uncat') ? undefined : line.id });
    else if (section === 'bills') openTxForm({ type: 'expense', billId: line.id });
    else if (section === 'debts') openTxForm({ type: 'expense', debtId: line.id });
    else if (section === 'savings') setGoalSheet({ open: true, id: line.id });
  };

  /** Tapping Actual: savings open the goal, everything else lists its transactions. */
  const openActual = (section: SectionKey, line: PlanLine) => (section === 'savings' ? setGoalSheet({ open: true, id: line.id }) : setLineSheet({ section, id: line.id }));

  /** Remove an income/expense line: drop its budget and this period's transactions (balances follow), undoable. */
  const removeLine = async (section: 'income' | 'expenses', line: PlanLine) => {
    const txs = lineTransactions(ledger, range, section, line.id);
    const ids = new Set(txs.map((t) => t.id));
    // Refunds of deleted spending would point at nothing, so they go too.
    for (const t of ledger.transactions) if (t.refundOf && ids.has(t.refundOf)) ids.add(t.id);
    const b = budgetFor(line.id);
    if (ids.size) {
      const ok = await confirm({
        title: `Remove ${line.name}?`,
        body: `This deletes its ${ids.size} transaction${ids.size === 1 ? '' : 's'} in ${fmtCycle(range)} and updates your account balances. You can undo right after.`,
        confirm: 'Remove',
        danger: true,
      });
      if (!ok) return;
    }
    setLineSheet(null);
    await commit([...(b ? [del('budgets', b.id)] : []), ...[...ids].map((id) => del('transactions', id))], { undoable: `${line.name} removed` });
  };

  const menuFor = (section: SectionKey, line: PlanLine): MenuItem[] => {
    const items: MenuItem[] = [
      {
        label: section === 'income' ? 'Record income' : section === 'savings' ? 'Add to goal' : section === 'bills' ? 'Record payment' : section === 'debts' ? 'Record payment' : 'Record spending',
        icon: 'plus',
        onSelect: () => recordActual(section, line),
      },
    ];
    if (section !== 'savings') items.push({ label: 'View & edit transactions', icon: 'edit', onSelect: () => openActual(section, line) });
    if (section === 'bills') items.push({ label: 'Edit bill', icon: 'edit', onSelect: () => setBillSheet({ open: true, id: line.id }) });
    if (section === 'debts') items.push({ label: 'Edit debt', icon: 'edit', onSelect: () => setDebtSheet({ open: true, id: line.id }) });
    if (section === 'savings') items.push({ label: 'Edit goal', icon: 'edit', onSelect: () => setGoalSheet({ open: true, id: line.id }) });
    if (section === 'income' || section === 'expenses') items.push('sep' as any, { label: 'Remove', icon: 'trash', onSelect: () => removeLine(section, line) });
    return items;
  };

  const left = plan.cashflow.find((r) => r.key === 'left')!;

  return (
    <div className="page plan">
      <PageHeader
        title={fmtCycle(range)}
        sub={
          <>
            Monthly plan · {fmtDate(range.from)} – {fmtDate(range.to)}
            {startDay > 1 && <> · starts on day {startDay}</>}
          </>
        }
        actions={!mobile && <PeriodSwitch />}
      />

      <div className="plan-grid">
        {/* Left column: Overview, Cashflow, Income */}
        <div className="plan-col">
          <section className="card mat-solid plan-card" aria-labelledby="pl-ov">
            <header className="plan-head">
              <h2 id="pl-ov">Overview</h2>
            </header>
            <dl className="plan-kv">
              <div>
                <dt>Start date</dt>
                <dd className="num">{fmtDate(range.from, 'long')}</dd>
              </div>
              <div>
                <dt>End date</dt>
                <dd className="num">{fmtDate(range.to, 'long')}</dd>
              </div>
              <div>
                <dt>Currency</dt>
                <dd>
                  {CURRENCY.code} (<Cur />)
                </dd>
              </div>
              <div>
                <dt>Start balance</dt>
                <dd>
                  <Money value={plan.startBalance} />
                </dd>
              </div>
            </dl>
          </section>

          <section className="card mat-solid plan-card" aria-labelledby="pl-cf">
            <header className="plan-head">
              <h2 id="pl-cf">Cashflow</h2>
            </header>
            <table className="plan-table">
              <thead>
                <tr>
                  <th />
                  <th className="r">Budget</th>
                  <th className="r">Actual</th>
                </tr>
              </thead>
              <tbody>
                {plan.cashflow.map((r) => (
                  <tr key={r.key} className={cx(r.key === 'left' && 'plan-total', r.key === 'start' && 'plan-muted')}>
                    <th scope="row">
                      {r.key !== 'start' && r.key !== 'left' && (
                        <span className={cx('plan-sign', r.key === 'income' ? 'is-pos' : 'is-neg')} aria-hidden>
                          {r.key === 'income' ? '+' : '−'}
                        </span>
                      )}
                      {r.label}
                    </th>
                    <td className="r">
                      <Money value={r.budget} />
                    </td>
                    <td className="r">
                      <Money value={r.actual} className={cx(r.key === 'left' && (r.actual < 0 ? 'plan-neg' : 'plan-pos'))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <PlanTable
            title="Income"
            section={plan.income}
            cols="budget-actual"
            onEdit={(l, v) => setBudget('income', l, v)}
            menu={(l) => menuFor('income', l)}
            onActual={(l) => openActual('income', l)}
            onAdd={() => setAddLine('income')}
            addLabel="Add income source"
            empty="Plan your expected income: salary, bonus, side work."
            leftLabel="To receive"
          />
        </div>

        {/* Middle column: Bills, Savings */}
        <div className="plan-col">
          <PlanTable
            title="Bills"
            section={plan.bills}
            cols="due-budget-actual"
            onEdit={(l, v) => setBudget('bills', l, v)}
            menu={(l) => menuFor('bills', l)}
            onActual={(l) => openActual('bills', l)}
            onAdd={() => setBillSheet({ open: true })}
            canEdit={(l) => ledger.bills.find((b) => b.id === l.id)?.cadence === 'monthly'}
            addLabel="Add bill"
            empty="Rent, electricity, internet, maid salary…"
          />
          <PlanTable
            title="Savings"
            section={plan.savings}
            cols="budget-actual"
            onEdit={(l, v) => setBudget('savings', l, v)}
            menu={(l) => menuFor('savings', l)}
            onActual={(l) => openActual('savings', l)}
            onAdd={() => setGoalSheet({ open: true })}
            addLabel="Add savings goal"
            empty="Laptop, vacation, emergency fund…"
          />
        </div>

        {/* Right column: Left to spend, Expenses, Debt */}
        <div className="plan-col">
          <section className="card plan-left tex-grain" aria-label="Left to spend">
            <span className="plan-left-label">Left to spend</span>
            <Money value={plan.leftToSpend} animate className="plan-left-value" />
            <div className="plan-left-sub">
              <span>
                Planned left <Money value={left.budget} />
              </span>
              <span>
                This period <Money value={left.actual} plus />
              </span>
            </div>
            <p className="plan-left-note">Expected income, minus what you've spent so far, minus the bills, debt payments and savings still to come this period.</p>
          </section>

          <PlanTable
            title="Expenses"
            section={plan.expenses}
            cols="budget-actual-left"
            onEdit={(l, v) => setBudget('expenses', l, v)}
            menu={(l) => menuFor('expenses', l)}
            onActual={(l) => openActual('expenses', l)}
            onAdd={() => setAddLine('expenses')}
            addLabel="Add expense line"
            empty="Food, market, family, transport…"
            note="Bill and debt payments are tracked in their own sections."
            progress
          />
          <PlanTable
            title="Debt"
            section={plan.debts}
            cols="due-budget-actual"
            onEdit={(l, v) => setBudget('debts', l, v)}
            menu={(l) => menuFor('debts', l)}
            onActual={(l) => openActual('debts', l)}
            onAdd={() => setDebtSheet({ open: true })}
            addLabel="Add debt"
            empty="Loans you are paying back."
            extra={(l) => {
              const rem = plan.debtRemaining.get(l.id);
              return rem != null ? (
                <span className="plan-extra">
                  <Money value={rem} decimals="never" /> left
                </span>
              ) : null;
            }}
          />
        </div>
      </div>

      <AddLineSheet kind={addLine} onClose={() => setAddLine(null)} />
      <LineSheet
        target={lineSheet}
        line={lineSheet ? plan[lineSheet.section].lines.find((l) => l.id === lineSheet.id) : undefined}
        onClose={() => setLineSheet(null)}
        onEditBudget={(s, l, v) => setBudget(s, l, v)}
        onAdd={(s, l) => recordActual(s, l)}
        onRemove={(s, l) => removeLine(s, l)}
        onEditItem={(s, l) => (s === 'bills' ? setBillSheet({ open: true, id: l.id }) : setDebtSheet({ open: true, id: l.id }))}
      />
      <BillSheet open={billSheet.open} id={billSheet.id} onClose={() => setBillSheet({ open: false })} />
      <DebtSheet open={debtSheet.open} id={debtSheet.id} onClose={() => setDebtSheet({ open: false })} />
      <GoalSheet open={goalSheet.open} id={goalSheet.id} onClose={() => setGoalSheet({ open: false })} />
    </div>
  );
}

/* ── Table with inline-editable budget column ── */

function PlanTable({
  title,
  section,
  cols,
  onEdit,
  menu,
  onActual,
  onAdd,
  addLabel,
  empty,
  note,
  progress,
  leftLabel = 'Left',
  extra,
  canEdit,
}: {
  canEdit?: (l: PlanLine) => boolean;
  title: string;
  section: PlanSection;
  cols: 'budget-actual' | 'due-budget-actual' | 'budget-actual-left';
  onEdit: (l: PlanLine, v: Minor) => void;
  menu: (l: PlanLine) => MenuItem[];
  onActual: (l: PlanLine) => void;
  onAdd: () => void;
  addLabel: string;
  empty: string;
  note?: string;
  progress?: boolean;
  leftLabel?: string;
  extra?: (l: PlanLine) => ReactNode;
}) {
  const m = useMenu();
  const [menuLine, setMenuLine] = useState<PlanLine | null>(null);
  const showDue = cols === 'due-budget-actual';
  const showLeft = cols === 'budget-actual-left';
  const editable = (l: PlanLine) => !l.id.startsWith('uncat') && (canEdit ? canEdit(l) : true);
  return (
    <section className="card mat-solid plan-card" aria-label={title}>
      <header className="plan-head">
        <h2>{title}</h2>
        <IconButton icon="plus" label={addLabel} size="sm" onClick={onAdd} />
      </header>
      {section.lines.length === 0 ? (
        <button className="plan-empty" onClick={onAdd}>
          <Icon name="plus" size={14} />
          <span>{empty}</span>
        </button>
      ) : (
        <table className="plan-table">
          <thead>
            <tr>
              <th />
              {showDue && <th className="c">Due</th>}
              <th className="r">Budget</th>
              <th className="r">Actual</th>
              {showLeft && <th className="r">{leftLabel}</th>}
              <th className="plan-menu-col" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {section.lines.map((l) => {
              const paid = showDue && l.budget > 0 && l.actual >= l.budget;
              return (
                <tr key={l.id} className={cx(paid && 'is-paid')} onContextMenu={(e) => { setMenuLine(l); m.openAt(e); }}>
                  <th scope="row">
                    <span className="plan-name">
                      {paid && <Icon name="check" size={13} className="plan-check" aria-label="Paid" />}
                      {l.name}
                    </span>
                    {extra?.(l)}
                    {progress && l.budget > 0 && <Progress thin value={l.actual / l.budget} state={l.actual > l.budget ? 'over' : l.actual / l.budget >= 0.85 ? 'near' : 'ok'} label={`${l.name} spent`} />}
                  </th>
                  {showDue && <td className="c num plan-due">{l.dueDay ?? '—'}</td>}
                  <td className="r">
                    {editable(l) ? (
                      <InlineMoney value={l.budget} onSave={(v) => onEdit(l, v)} label={`${l.name} budget`} />
                    ) : l.budget ? (
                      <Money value={l.budget} />
                    ) : (
                      <span className="muted" title="Not due this period">—</span>
                    )}
                  </td>
                  <td className="r">
                    <button className="inline-money" aria-label={`${l.name} actual: view and edit transactions`} onClick={() => onActual(l)}>
                      <Money value={l.actual} className={cx(l.actual === 0 && 'muted')} />
                    </button>
                  </td>
                  {showLeft && (
                    <td className="r">
                      <Money value={l.left} className={cx(l.left < 0 && 'plan-neg')} />
                    </td>
                  )}
                  <td className="plan-menu-col">
                    <IconButton icon="more" label={`${l.name} actions`} size="sm" onClick={(e) => { setMenuLine(l); m.openFrom(e.currentTarget); }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="plan-total">
              <th scope="row">Total</th>
              {showDue && <td />}
              <td className="r">
                <Money value={section.budget} />
              </td>
              <td className="r">
                <Money value={section.actual} />
              </td>
              {showLeft && (
                <td className="r">
                  <Money value={section.budget - section.actual} className={cx(section.budget - section.actual < 0 && 'plan-neg')} />
                </td>
              )}
              <td />
            </tr>
          </tfoot>
        </table>
      )}
      {note && section.lines.length > 0 && <p className="plan-note">{note}</p>}
      <Menu anchor={m.anchor} onClose={m.close} items={menuLine ? menu(menuLine) : []} />
    </section>
  );
}

function InlineMoney({ value, onSave, label }: { value: Minor; onSave: (v: Minor) => void; label: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Minor | null>(value);
  const hidden = useHidden();
  const ref = useRef<HTMLDivElement>(null);
  if (!editing)
    return (
      <button
        className={cx('inline-money', value === 0 && 'is-empty')}
        aria-label={`Edit ${label}`}
        onClick={() => {
          setDraft(value || null);
          setEditing(true);
        }}
      >
        {value === 0 ? <span className="muted">Set</span> : <Money value={value} />}
        {!hidden && <Icon name="edit" size={11} className="inline-money-pen" />}
      </button>
    );
  const done = (save: boolean) => {
    setEditing(false);
    if (save && (draft ?? 0) !== value && (draft ?? 0) >= 0) onSave(draft ?? 0);
  };
  return (
    <div
      ref={ref}
      className="inline-money-edit"
      onBlur={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node)) done(true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done(true);
        if (e.key === 'Escape') {
          e.stopPropagation();
          done(false);
        }
      }}
    >
      <MoneyInput value={draft} onChange={setDraft} autoFocus />
    </div>
  );
}

/* ── Add an income source / expense line ── */

function AddLineSheet({ kind, onClose }: { kind: 'income' | 'expenses' | null; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const [last, setLast] = useState(kind);
  if (kind && kind !== last) setLast(kind);
  const k = kind ?? last;
  const catKind = k === 'income' ? 'income' : 'expense';
  const available = ledger.categories.filter((c) => c.kind === catKind && !c.archived && !ledger.budgets.some((b) => b.categoryId === c.id));
  const [categoryId, setCategoryId] = useState('');
  const [newName, setNewName] = useState('');
  const [amount, setAmount] = useState<Minor | null>(null);
  const [err, setErr] = useState('');

  const save = async () => {
    if (!categoryId && !newName.trim()) return setErr('Pick a category or name a new one');
    if (amount == null || amount < 0) return setErr('Enter the planned amount');
    let cat = categoryId;
    const ops = [];
    if (cat === '__new' || !cat) {
      const name = newName.trim();
      const exists = ledger.categories.find((c) => c.kind === catKind && c.name.toLowerCase() === name.toLowerCase());
      if (exists) cat = exists.id;
      else {
        cat = uid();
        ops.push(put('categories', { id: cat, name, kind: catKind, icon: catKind === 'income' ? 'plus' : 'tag', archived: false }));
      }
    }
    const existing = ledger.budgets.find((b) => b.categoryId === cat);
    ops.push(put('budgets', existing ? { ...existing, amount } : { id: uid(), categoryId: cat, amount }));
    await commit(ops);
    setCategoryId('');
    setNewName('');
    setAmount(null);
    setErr('');
    onClose();
  };

  return (
    <Sheet
      open={!!kind}
      onClose={onClose}
      title={k === 'income' ? 'Add income source' : 'Add expense line'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Add to plan
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Category">
          <NativeSelect
            value={categoryId}
            onChange={(v) => {
              setCategoryId(v);
              setErr('');
            }}
            placeholder="Choose…"
            options={[...available.map((c) => ({ value: c.id, label: c.name })), { value: '__new', label: '+ New category…' }]}
          />
        </Field>
        {(categoryId === '__new' || available.length === 0) && (
          <Field label="New category name">
            <TextInput value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={k === 'income' ? 'e.g. One card, Loan return' : 'e.g. Lunch, Market'} autoFocus maxLength={40} />
          </Field>
        )}
        <Field label={k === 'income' ? 'Expected this month' : 'Monthly budget'} error={err}>
          <MoneyInput value={amount} onChange={setAmount} invalid={!!err} />
        </Field>
      </div>
    </Sheet>
  );
}

/* ── One line's transactions: add, edit (tap → detail → Edit/Delete), remove ── */

function LineSheet({
  target,
  line,
  onClose,
  onEditBudget,
  onAdd,
  onRemove,
  onEditItem,
}: {
  target: { section: PlanSectionKey; id: string } | null;
  line?: PlanLine;
  onClose: () => void;
  onEditBudget: (s: SectionKey, l: PlanLine, v: Minor) => void;
  onAdd: (s: SectionKey, l: PlanLine) => void;
  onRemove: (s: 'income' | 'expenses', l: PlanLine) => void;
  onEditItem: (s: 'bills' | 'debts', l: PlanLine) => void;
}) {
  const ledger = useApp((s) => s.ledger);
  const { range } = usePeriod();
  // Keep showing the last line while the sheet animates out (or after its last transaction is deleted).
  const [last, setLast] = useState<{ section: PlanSectionKey; line: PlanLine } | null>(null);
  if (target && line && (last?.line !== line || last.section !== target.section)) setLast({ section: target.section, line });
  const cur = target && line ? { section: target.section, line } : last;
  if (!cur) return null;
  const { section, line: l } = cur;
  const txs = lineTransactions(ledger, range, section, l.id);
  const total = txs.reduce((s, t) => s + lineAmount(t), 0);
  const isCat = section === 'income' || section === 'expenses';
  const bill = section === 'bills' ? ledger.bills.find((b) => b.id === l.id) : undefined;
  const budgetEditable = !l.id.startsWith('uncat') && (section !== 'bills' || bill?.cadence === 'monthly');

  /** Delete transactions plus any refunds pointing at them (a refund can't outlive its purchase). */
  const withRefunds = (ids: Iterable<string>) => {
    const all = new Set(ids);
    for (const t of ledger.transactions) if (t.refundOf && all.has(t.refundOf)) all.add(t.id);
    return [...all].map((id) => del('transactions', id));
  };

  /** Type the Actual directly: 0 clears, lower trims newest first, higher adds the difference. */
  const setActual = async (target: Minor) => {
    const { update, remove, add } = adjustLineActual(txs, target);
    const ops = [
      ...withRefunds(remove),
      ...update.map((u) => put('transactions', { ...ledger.transactions.find((t) => t.id === u.id)!, amount: u.amount, updatedAt: now() })),
    ];
    if (add > 0) {
      const d = today();
      const accountId = txs.find((t) => t.accountId)?.accountId ?? sortTx(ledger.transactions).find((t) => t.accountId)?.accountId ?? ledger.accounts.find((a) => !a.archived)?.id;
      const row: Transaction = {
        id: uid(),
        type: section === 'income' ? 'income' : 'expense',
        amount: add,
        accountId,
        categoryId: isCat ? (l.id.startsWith('uncat') ? undefined : l.id) : bill?.categoryId,
        billId: bill?.id,
        debtId: section === 'debts' ? l.id : undefined,
        date: d >= range.from && d <= range.to ? d : range.to,
        description: '',
        createdAt: now(),
        updatedAt: now(),
      };
      ops.push(put('transactions', row));
    }
    if (ops.length) await commit(ops, { undoable: target === 0 ? `${l.name} cleared` : 'Actual updated' });
  };
  return (
    <Sheet
      open={!!target}
      onClose={onClose}
      title={l.name}
      footer={
        <>
          {isCat ? (
            <Button variant="ghost" icon="trash" onClick={() => onRemove(section, l)}>
              Remove
            </Button>
          ) : (
            <Button variant="ghost" icon="edit" onClick={() => onEditItem(section, l)}>
              Edit {section === 'bills' ? 'bill' : 'debt'}
            </Button>
          )}
          <Button variant="primary" icon="plus" onClick={() => onAdd(section, l)}>
            {section === 'income' ? 'Add income' : section === 'expenses' ? 'Add spending' : 'Add payment'}
          </Button>
        </>
      }
    >
      <dl className="plan-kv">
        <div>
          <dt>Budget</dt>
          <dd>{budgetEditable ? <InlineMoney value={l.budget} onSave={(v) => onEditBudget(section, l, v)} label={`${l.name} budget`} /> : <Money value={l.budget} />}</dd>
        </div>
        <div>
          <dt>Actual · {fmtCycle(range)}</dt>
          <dd>
            <InlineMoney value={total} onSave={setActual} label={`${l.name} actual`} />
          </dd>
        </div>
      </dl>
      {txs.length === 0 ? (
        <p className="plan-note">Nothing recorded this period. Tap Actual to enter an amount, or add one below.</p>
      ) : (
        <>
          <p className="plan-note">Tap Actual to change it (0 clears it), or tap a transaction to edit it. Account balances update automatically.</p>
          <div className="list">
            {txs.map((t) => (
              <div key={t.id} className="line-tx">
                <TxRow t={t} ledger={ledger} />
                <IconButton icon="trash" label="Delete transaction" size="sm" onClick={() => commit(withRefunds([t.id]), { undoable: 'Transaction deleted' })} />
              </div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}
