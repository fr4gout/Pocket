import { useMemo, useState } from 'react';
import { budgetStatuses, fmtCycle, spendByCategory, today, diffDays, type Budget, type Minor } from '../engine';
import { commit, del, put, uid, useApp } from '../data/store';
import { openTxForm, usePeriod } from '../data/ui';
import { useIsMobile } from '../lib/hooks';
import { Sheet } from '../ui/overlay';
import { Button, Empty, Field, Glyph, IconButton, Money, MoneyInput, NativeSelect, PageHeader, Progress, cx } from '../ui/primitives';
import { PeriodSwitch } from './Shell';
import { categoryColor } from '../ui/colors';

export function Budgets() {
  const ledger = useApp((s) => s.ledger);
  const mobile = useIsMobile();
  const { range, isCurrent } = usePeriod();
  const [sheet, setSheet] = useState<{ open: boolean; budget?: Budget }>({ open: false });
  const t0 = today();
  const cats = useMemo(() => new Map(ledger.categories.map((c) => [c.id, c])), [ledger.categories]);
  const expenseBudgets = ledger.budgets.filter((b) => cats.get(b.categoryId)?.kind === 'expense');
  const statuses = useMemo(() => budgetStatuses(expenseBudgets, ledger.transactions, range, t0).sort((a, b) => b.progress - a.progress), [expenseBudgets, ledger.transactions, range, t0]);
  const total = statuses.reduce((s, b) => s + b.budget.amount, 0);
  const spent = statuses.reduce((s, b) => s + b.spent, 0);
  const spend = useMemo(() => spendByCategory(ledger.transactions, range), [ledger.transactions, range]);
  const unbudgeted = [...spend.entries()].filter(([id, v]) => v > 0 && !expenseBudgets.some((b) => b.categoryId === id));
  const unbudgetedTotal = unbudgeted.reduce((s, [, v]) => s + v, 0);
  const daysLeft = isCurrent ? diffDays(t0, range.to) + 1 : 0;

  return (
    <div className="page">
      <PageHeader
        title="Budgets"
        sub={`Monthly spending limits · ${fmtCycle(range)}`}
        actions={
          <>
            {!mobile && <PeriodSwitch />}
            <Button variant="primary" icon="plus" onClick={() => setSheet({ open: true })}>
              New budget
            </Button>
          </>
        }
      />
      {statuses.length === 0 ? (
        <Empty icon="gauge" watermark title="No budgets yet" body="Set a monthly limit for the categories you want to keep an eye on. Progress updates as you spend." action={<Button variant="primary" icon="plus" onClick={() => setSheet({ open: true })}>Create budget</Button>} />
      ) : (
        <>
          <section className="card mat-solid bud-summary">
            <div className="bud-summary-main">
              <span className="stat-label">Spent of budgeted</span>
              <div className="bud-summary-fig">
                <Money value={spent} decimals="never" className="stat-value" />
                <span className="muted">
                  / <Money value={total} decimals="never" />
                </span>
              </div>
              <Progress value={total ? spent / total : 0} state={spent > total ? 'over' : spent / total > 0.85 ? 'near' : 'ok'} label="Total budget used" />
            </div>
            <div className="bud-summary-side">
              <div className="stat">
                <span className="stat-label">{total - spent >= 0 ? 'Remaining' : 'Over'}</span>
                <Money value={Math.abs(total - spent)} decimals="never" className="stat-value" />
                {isCurrent && daysLeft > 0 && total - spent > 0 && (
                  <span className="stat-sub">
                    <Money value={Math.floor((total - spent) / daysLeft)} decimals="never" /> a day for {daysLeft} days
                  </span>
                )}
              </div>
              {unbudgetedTotal > 0 && (
                <div className="stat">
                  <span className="stat-label">Outside budgets</span>
                  <Money value={unbudgetedTotal} decimals="never" className="stat-value" />
                  <span className="stat-sub">{unbudgeted.length} categories</span>
                </div>
              )}
            </div>
          </section>
          <div className="card mat-solid list">
            {statuses.map((s) => {
              const c = cats.get(s.budget.categoryId);
              return (
                <div key={s.budget.id} className="list-row list-row-tall bud-row">
                  <Glyph icon={c?.icon ?? 'tag'} color={categoryColor(c)} />
                  <button className="list-main" onClick={() => setSheet({ open: true, budget: s.budget })}>
                    <span className="bud-row-top">
                      <span className="list-title">{c?.name}</span>
                      <span className="num bud-row-fig">
                        <Money value={s.spent} decimals="never" /> <span className="muted">of <Money value={s.budget.amount} decimals="never" /></span>
                      </span>
                    </span>
                    <Progress value={s.progress} state={s.state} color={categoryColor(c)} label={`${c?.name} budget used`} />
                    <span className={cx('bud-row-foot', s.state === 'over' && 'is-over')}>
                      {s.state === 'over' ? (
                        <>
                          <strong>Over by <Money value={-s.remaining} decimals="never" /></strong>
                        </>
                      ) : (
                        <>
                          <Money value={s.remaining} decimals="never" /> left
                        </>
                      )}
                      {isCurrent && diffDays(range.from, t0) >= 5 && s.pace > 1.15 && s.state !== 'over' && <span> · spending faster than the month</span>}
                    </span>
                  </button>
                  <IconButton icon="plus" label={`Add ${c?.name} expense`} size="sm" onClick={() => openTxForm({ type: 'expense', categoryId: s.budget.categoryId })} />
                </div>
              );
            })}
          </div>
          {unbudgeted.length > 0 && (
            <>
              <h2 className="group-label">Spending without a budget</h2>
              <div className="card mat-solid list">
                {unbudgeted
                  .sort((a, b) => b[1] - a[1])
                  .map(([id, v]) => {
                    const c = cats.get(id);
                    return (
                      <div key={id} className="list-row">
                        <Glyph icon={c?.icon ?? 'tag'} size="sm" color={categoryColor(c)} />
                        <span className="list-main">
                          <span className="list-title">{c?.name ?? 'Uncategorised'}</span>
                        </span>
                        <Money value={v} decimals="never" className="list-amt" />
                        {c && (
                          <Button variant="ghost" size="sm" onClick={() => setSheet({ open: true, budget: { id: '', categoryId: id, amount: Math.ceil(v / 50000) * 50000 } })}>
                            Set budget
                          </Button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </>
          )}
        </>
      )}
      <BudgetSheet open={sheet.open} budget={sheet.budget} onClose={() => setSheet({ open: false })} />
    </div>
  );
}

function BudgetSheet({ open, budget, onClose }: { open: boolean; budget?: Budget; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const existing = budget?.id ? budget : undefined;
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState<Minor | null>(null);
  const [err, setErr] = useState('');
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setCategoryId(budget?.categoryId ?? '');
      setAmount(budget?.amount ?? null);
      setErr('');
    }
  }
  const taken = new Set(ledger.budgets.map((b) => b.categoryId));
  const options = ledger.categories.filter((c) => c.kind === 'expense' && !c.archived && (!taken.has(c.id) || c.id === budget?.categoryId));
  const save = async () => {
    if (!categoryId) return setErr('Choose a category');
    if (!amount || amount <= 0) return setErr('Enter a monthly limit');
    const prev = ledger.budgets.find((b) => b.categoryId === categoryId);
    await commit([put('budgets', { id: prev?.id ?? uid(), categoryId, amount })], { undoable: prev ? 'Budget updated' : 'Budget created' });
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="sm"
      title={existing ? 'Edit budget' : 'New budget'}
      footer={
        <>
          {existing && (
            <Button variant="ghost" icon="trash" onClick={async () => { await commit([del('budgets', existing.id)], { undoable: 'Budget removed' }); onClose(); }}>
              Remove
            </Button>
          )}
          <Button variant="primary" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Category">
          <NativeSelect value={categoryId} onChange={setCategoryId} placeholder="Choose" options={options.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Monthly limit" error={err}>
          <MoneyInput value={amount} onChange={setAmount} invalid={!!err} autoFocus />
        </Field>
        <p className="form-note">Refunds reduce what counts against a budget. Bill and debt payments count toward their category here too. The monthly plan shows them separately.</p>
      </div>
    </Sheet>
  );
}
