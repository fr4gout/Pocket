import { useEffect, useMemo, useState } from 'react';
import { fmtDate, goalStatus, today, type Goal, type Minor } from '../engine';
import { commit, del, now, put, uid, useApp } from '../data/store';
import { Ring } from '../ui/charts';
import { PALETTE } from '../ui/colors';
import { Sheet, useConfirm } from '../ui/overlay';
import { Button, Empty, Field, Money, MoneyInput, PageHeader, Progress, Segmented, TextInput, cx } from '../ui/primitives';

export function Goals() {
  const ledger = useApp((s) => s.ledger);
  const [sheet, setSheet] = useState<{ open: boolean; id?: string }>({ open: false });
  const t0 = today();
  const goals = useMemo(() => ledger.goals.filter((g) => !g.archived).map((g) => goalStatus(g, ledger.goalEntries, t0)), [ledger.goals, ledger.goalEntries, t0]);
  const total = goals.reduce((s, g) => s + g.saved, 0);
  const target = goals.reduce((s, g) => s + g.goal.target, 0);
  const monthly = goals.reduce((s, g) => s + (g.goal.monthlyPlan ?? 0), 0);

  return (
    <div className="page">
      <PageHeader
        title="Savings goals"
        sub={
          goals.length ? (
            <>
              <Money value={total} decimals="never" /> saved of <Money value={target} decimals="never" /> · planning <Money value={monthly} decimals="never" /> a month
            </>
          ) : (
            'Set money aside for the things that matter'
          )
        }
        actions={
          <Button variant="primary" icon="plus" onClick={() => setSheet({ open: true })}>
            New goal
          </Button>
        }
      />
      {goals.length === 0 ? (
        <Empty icon="target" watermark title="No goals yet" body="A laptop, a trip to Cox's Bazar, an emergency fund. Give each a target and a monthly plan, then add money as you save." action={<Button variant="primary" icon="plus" onClick={() => setSheet({ open: true })}>Create a goal</Button>} />
      ) : (
        <div className="goal-grid">
          {goals.map((s, gi) => (
            <button key={s.goal.id} className="card mat-solid goal-card" onClick={() => setSheet({ open: true, id: s.goal.id })}>
              <div className="goal-top">
                <Ring value={s.progress} size={52} color={PALETTE[(gi * 5 + 2) % PALETTE.length]} />
                <div className="goal-head">
                  <span className="goal-name">{s.goal.name}</span>
                  <span className="goal-meta">{s.goal.deadline ? `By ${fmtDate(s.goal.deadline)}` : 'No deadline'}</span>
                </div>
              </div>
              <div className="goal-amounts">
                <Money value={s.saved} className="goal-saved" decimals="never" />
                <span className="muted">
                  of <Money value={s.goal.target} decimals="never" />
                </span>
              </div>
              <Progress value={s.progress} thin color={PALETTE[(gi * 5 + 2) % PALETTE.length]} label={`${s.goal.name} progress`} />
              <div className="goal-foot">
                {s.remaining === 0 ? (
                  <strong>Reached ✓</strong>
                ) : s.perMonth ? (
                  <span>
                    Needs <Money value={s.perMonth} decimals="never" />
                    /month
                  </span>
                ) : (
                  <span>
                    <Money value={s.remaining} decimals="never" /> to go
                  </span>
                )}
                {s.goal.monthlyPlan ? (
                  <span className="muted">
                    Plan <Money value={s.goal.monthlyPlan} decimals="never" />
                  </span>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      )}
      <GoalSheet open={sheet.open} id={sheet.id} onClose={() => setSheet({ open: false })} />
    </div>
  );
}

export function GoalSheet({ open, id, onClose }: { open: boolean; id?: string; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const goal = id ? ledger.goals.find((g) => g.id === id) : undefined;
  const entries = useMemo(() => (goal ? ledger.goalEntries.filter((e) => e.goalId === goal.id).sort((a, b) => (a.date < b.date ? 1 : -1)) : []), [goal, ledger.goalEntries]);
  const confirm = useConfirm();
  const [mode, setMode] = useState<'add' | 'edit'>('add');
  const [name, setName] = useState('');
  const [target, setTarget] = useState<Minor | null>(null);
  const [monthlyPlan, setMonthlyPlan] = useState<Minor | null>(null);
  const [deadline, setDeadline] = useState('');
  const [contrib, setContrib] = useState<Minor | null>(null);
  const [dir, setDir] = useState<'in' | 'out'>('in');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setMode(goal ? 'add' : 'edit');
    setName(goal?.name ?? '');
    setTarget(goal?.target ?? null);
    setMonthlyPlan(goal?.monthlyPlan ?? null);
    setDeadline(goal?.deadline ?? '');
    setContrib(goal?.monthlyPlan ?? null);
    setDir('in');
    setNote('');
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);

  const saveGoal = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Name your goal';
    if (!target || target <= 0) e.target = 'Set a target amount';
    setErrors(e);
    if (Object.keys(e).length) return;
    const row: Goal = {
      id: goal?.id ?? uid(),
      name: name.trim(),
      target: target!,
      monthlyPlan: monthlyPlan ?? undefined,
      deadline: deadline || undefined,
      createdAt: goal?.createdAt ?? now(),
      archived: false,
    };
    if (!row.monthlyPlan) delete row.monthlyPlan;
    if (!row.deadline) delete row.deadline;
    await commit([put('goals', row)], { undoable: goal ? 'Goal updated' : 'Goal created' });
    onClose();
  };

  const saveContribution = async () => {
    if (!goal) return;
    if (!contrib || contrib <= 0) return setErrors({ contrib: 'Enter an amount' });
    const saved = entries.reduce((s, x) => s + x.amount, 0);
    if (dir === 'out' && contrib > saved) return setErrors({ contrib: 'You can’t withdraw more than is saved' });
    await commit([put('goalEntries', { id: uid(), goalId: goal.id, amount: dir === 'in' ? contrib : -contrib, date: today(), note: note.trim() || undefined })], {
      undoable: dir === 'in' ? 'Added to goal' : 'Withdrawn from goal',
    });
    setContrib(null);
    setNote('');
    setErrors({});
  };

  const remove = async () => {
    if (!goal) return;
    const ok = await confirm({ title: `Delete “${goal.name}”?`, body: 'Its savings history will be deleted too.', confirm: 'Delete goal', danger: true });
    if (!ok) return;
    await commit([del('goals', goal.id), ...entries.map((e) => del('goalEntries', e.id))], { undoable: 'Goal deleted' });
    onClose();
  };

  const saved = entries.reduce((s, x) => s + x.amount, 0);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={goal ? goal.name : 'New savings goal'}
      footer={
        mode === 'edit' ? (
          <>
            {goal && (
              <Button variant="ghost" icon="trash" onClick={remove}>
                Delete
              </Button>
            )}
            <Button variant="primary" onClick={saveGoal}>
              {goal ? 'Save goal' : 'Create goal'}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={saveContribution}>
            {dir === 'in' ? 'Add to goal' : 'Withdraw'}
          </Button>
        )
      }
    >
      {goal && <Segmented label="Mode" value={mode} onChange={setMode} options={[{ value: 'add', label: 'Add money' }, { value: 'edit', label: 'Edit goal' }]} />}
      {mode === 'edit' ? (
        <div className="form-stack" style={{ marginTop: goal ? 16 : 0 }}>
          <Field label="Name" error={errors.name}>
            <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. New laptop" autoFocus={!goal} maxLength={60} />
          </Field>
          <div className="form-row">
            <Field label="Target" error={errors.target}>
              <MoneyInput value={target} onChange={setTarget} invalid={!!errors.target} />
            </Field>
            <Field label="Monthly plan" optional hint="Shows in your monthly plan">
              <MoneyInput value={monthlyPlan} onChange={setMonthlyPlan} />
            </Field>
          </div>
          <Field label="Target date" optional>
            <TextInput type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} min={today()} />
          </Field>
          <p className="form-note">Goals set money aside on paper. Your account balances don't change. If you keep the money in a separate account, record a transfer to it as well.</p>
        </div>
      ) : (
        goal && (
          <div className="form-stack" style={{ marginTop: 16 }}>
            <div className="goal-sheet-sum">
              <Money value={saved} className="goal-saved" decimals="never" />
              <span className="muted">
                of <Money value={goal.target} decimals="never" />
              </span>
              <Progress value={goal.target ? saved / goal.target : 0} label="Progress" />
            </div>
            <Segmented size="sm" label="Direction" value={dir} onChange={setDir} options={[{ value: 'in', label: 'Add' }, { value: 'out', label: 'Withdraw' }]} />
            <Field label="Amount" error={errors.contrib}>
              <MoneyInput value={contrib} onChange={setContrib} invalid={!!errors.contrib} autoFocus />
            </Field>
            <Field label="Note" optional>
              <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} />
            </Field>
            {entries.length > 0 && (
              <div>
                <h3 className="mini-title">History</h3>
                <ul className="entry-list">
                  {entries.slice(0, 12).map((e) => (
                    <li key={e.id}>
                      <span>{fmtDate(e.date)}</span>
                      <span className="muted">{e.note ?? ''}</span>
                      <Money value={e.amount} plus className={cx('num', e.amount < 0 && 'muted')} />
                      <button className="icon-btn icon-btn-sm" aria-label="Delete entry" onClick={() => commit([del('goalEntries', e.id)], { undoable: 'Entry removed' })}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )
      )}
    </Sheet>
  );
}
