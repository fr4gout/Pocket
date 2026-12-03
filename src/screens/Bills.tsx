import { useEffect, useMemo, useState } from 'react';
import {
  addDays as addDaysIso,
  ACCOUNT_TYPE_LABEL,
  CADENCE_LABEL,
  debtRemaining,
  fmtDate,
  fromISO,
  monthlyCommitment,
  today,
  toISO,
  upcoming,
  type Bill,
  type Cadence,
  type Debt,
  type Minor,
} from '../engine';
import { commit, del, now, put, uid, useApp } from '../data/store';
import { openTxForm } from '../data/ui';
import { Icon } from '../ui/icons';
import { categoryColor } from '../ui/colors';
import { Menu, Sheet, useConfirm, useMenu, NativeSelect } from '../ui/overlay';
import { Badge, Button, Card, Empty, Field, Glyph, IconButton, Money, MoneyInput, PageHeader, Progress, SectionHead, Segmented, Switch, TextInput, cx } from '../ui/primitives';

export function Bills() {
  const ledger = useApp((s) => s.ledger);
  const [sheet, setSheet] = useState<{ open: boolean; id?: string }>({ open: false });
  const [debtSheet, setDebtSheet] = useState<{ open: boolean; id?: string }>({ open: false });
  const [tab, setTab] = useState<'all' | 'bill' | 'subscription'>('all');
  const m = useMenu();
  const [menuBill, setMenuBill] = useState<Bill | null>(null);
  const confirm = useConfirm();
  const t0 = today();

  const bills = ledger.bills.filter((b) => tab === 'all' || b.kind === tab).sort((a, b) => Number(b.active) - Number(a.active) || (a.nextDue < b.nextDue ? -1 : 1));
  const next30 = useMemo(() => upcoming(ledger.bills, t0, 30), [ledger.bills, t0]);
  const monthly = monthlyCommitment(ledger.bills);
  const subs = monthlyCommitment(ledger.bills.filter((b) => b.kind === 'subscription'));
  const overdue = ledger.bills.filter((b) => b.active && !b.autoPost && b.nextDue < t0);

  const removeBill = async (b: Bill) => {
    const ok = await confirm({ title: `Delete “${b.name}”?`, body: 'Past payments stay in your transactions; they just won’t be linked to this bill.', confirm: 'Delete bill', danger: true });
    if (!ok) return;
    const linked = ledger.transactions.filter((t) => t.billId === b.id).map((t) => put('transactions', { ...t, billId: undefined }));
    await commit([del('bills', b.id), ...linked], { undoable: 'Bill deleted' });
  };

  return (
    <div className="page">
      <PageHeader
        title="Bills & debts"
        sub="Recurring payments, subscriptions and loans you are paying back"
        actions={
          <>
            <Button variant="secondary" icon="loan" onClick={() => setDebtSheet({ open: true })}>
              Add debt
            </Button>
            <Button variant="primary" icon="plus" onClick={() => setSheet({ open: true })}>
              Add bill
            </Button>
          </>
        }
      />

      <section className="card mat-solid stat-row">
        <div className="stat">
          <span className="stat-label">Monthly commitment</span>
          <Money value={monthly} className="stat-value" decimals="never" />
          <span className="stat-sub">All active bills, monthly equivalent</span>
        </div>
        <div className="stat">
          <span className="stat-label">Subscriptions</span>
          <Money value={subs} className="stat-value" decimals="never" />
          <span className="stat-sub">
            <Money value={subs * 12} decimals="never" /> a year
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Due in 30 days</span>
          <Money value={next30.reduce((s, o) => s + o.bill.amount, 0)} className="stat-value" decimals="never" />
          <span className="stat-sub">{next30.length} payments</span>
        </div>
      </section>

      {overdue.length > 0 && (
        <div className="notice notice-neg">
          <Icon name="calendar" size={16} />
          <span>
            <strong>{overdue.length} unpaid</strong> — {overdue.map((b) => b.name).join(', ')}
          </span>
        </div>
      )}

      <div className="split">
        <div className="split-main">
          <div className="toolbar">
            <Segmented size="sm" label="Show" value={tab} onChange={setTab} options={[{ value: 'all', label: 'All' }, { value: 'bill', label: 'Bills' }, { value: 'subscription', label: 'Subscriptions' }]} />
          </div>
          {bills.length === 0 ? (
            <Empty icon="calendar" title="No bills yet" body="Add rent, utilities, internet or subscriptions to see what's coming and keep your monthly plan accurate." action={<Button variant="primary" icon="plus" onClick={() => setSheet({ open: true })}>Add bill</Button>} />
          ) : (
            <div className="card mat-solid list">
              {bills.map((b) => {
                const acc = ledger.accounts.find((a) => a.id === b.accountId);
                const cat = ledger.categories.find((c) => c.id === b.categoryId);
                const late = b.active && !b.autoPost && b.nextDue < t0;
                return (
                  <div key={b.id} className={cx('list-row', !b.active && 'is-muted')} onContextMenu={(e) => { setMenuBill(b); m.openAt(e); }}>
                    <Glyph icon={cat?.icon ?? 'calendar'} color={categoryColor(cat)} />
                    <button className="list-main" onClick={() => setSheet({ open: true, id: b.id })}>
                      <span className="list-title">
                        {b.name}
                        {b.kind === 'subscription' && <Badge>Subscription</Badge>}
                        {b.autoPost && <Badge tone="outline">Auto</Badge>}
                        {late && <Badge tone="neg">Overdue</Badge>}
                        {!b.active && <Badge>Paused</Badge>}
                      </span>
                      <span className="list-meta">
                        {CADENCE_LABEL[b.cadence]} · {acc?.name ?? '—'} · {b.active ? `next ${fmtDate(b.nextDue, 'relative').replace(/^(In|Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase())}` : 'paused'}
                      </span>
                    </button>
                    <Money value={b.amount} className="list-amt" />
                    {b.active && !b.autoPost && (
                      <Button variant="secondary" size="sm" onClick={() => openTxForm({ type: 'expense', billId: b.id })}>
                        Pay
                      </Button>
                    )}
                    <IconButton icon="more" label="Actions" size="sm" onClick={(e) => { setMenuBill(b); m.openFrom(e.currentTarget); }} />
                  </div>
                );
              })}
            </div>
          )}

          <SectionHead title="Debts" sub="Loans and money you owe people. Credit cards live under Accounts." action={<Button variant="ghost" size="sm" icon="plus" onClick={() => setDebtSheet({ open: true })}>Add</Button>} />
          {ledger.debts.length === 0 ? (
            <p className="muted-note">No debts tracked. Add a loan to plan repayments and see what's left to pay.</p>
          ) : (
            <div className="card mat-solid list">
              {ledger.debts.map((d) => {
                const rem = debtRemaining(d, ledger);
                const paid = d.principal - rem;
                return (
                  <div key={d.id} className={cx('list-row list-row-tall', !d.active && 'is-muted')}>
                    <Glyph icon="loan" color="var(--neg)" />
                    <button className="list-main" onClick={() => setDebtSheet({ open: true, id: d.id })}>
                      <span className="list-title">
                        {d.name}
                        {rem === 0 && <Badge tone="pos">Paid off</Badge>}
                      </span>
                      <span className="list-meta">
                        {d.lender ? `${d.lender} · ` : ''}
                        <Money value={d.monthlyPayment} decimals="never" />/month · due day {d.dueDay}
                      </span>
                      <Progress value={d.principal ? paid / d.principal : 0} thin state="good" label={`${d.name} repaid`} />
                    </button>
                    <span className="list-amt-stack">
                      <Money value={rem} decimals="never" />
                      <small>left of <Money value={d.principal} decimals="never" /></small>
                    </span>
                    {rem > 0 && (
                      <Button variant="secondary" size="sm" onClick={() => openTxForm({ type: 'expense', debtId: d.id })}>
                        Pay
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <Card className="split-side">
          <SectionHead title="Next 30 days" />
          {next30.length === 0 ? (
            <p className="muted-note">Nothing scheduled.</p>
          ) : (
            <ul className="due-list">
              {next30.map((o) => (
                <li key={o.bill.id + o.date}>
                  <span className={`due-date${o.date <= addDaysIso(t0, 3) ? ' is-soon' : ''}`}>
                    <strong className="num">{fromISO(o.date).getDate()}</strong>
                    <small>{fmtDate(o.date).split(' ')[1]}</small>
                  </span>
                  <span className="due-name">
                    {o.bill.name}
                    <small>{fmtDate(o.date, 'relative')}</small>
                  </span>
                  <Money value={o.bill.amount} decimals="never" className="due-amt" />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <BillSheet open={sheet.open} id={sheet.id} onClose={() => setSheet({ open: false })} />
      <DebtSheet open={debtSheet.open} id={debtSheet.id} onClose={() => setDebtSheet({ open: false })} />
      <Menu
        anchor={m.anchor}
        onClose={m.close}
        items={
          menuBill
            ? [
                { label: 'Record payment', icon: 'check', onSelect: () => openTxForm({ type: 'expense', billId: menuBill.id }) },
                { label: 'Edit', icon: 'edit', onSelect: () => setSheet({ open: true, id: menuBill.id }) },
                { label: menuBill.active ? 'Pause' : 'Resume', icon: 'calendar', onSelect: () => commit([put('bills', { ...menuBill, active: !menuBill.active })]) },
                'sep',
                { label: 'Delete', icon: 'trash', danger: true, onSelect: () => removeBill(menuBill) },
              ]
            : []
        }
      />
    </div>
  );
}

/* ── Bill editor ── */

export function BillSheet({ open, id, onClose }: { open: boolean; id?: string; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const bill = id ? ledger.bills.find((b) => b.id === id) : undefined;
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Bill['kind']>('bill');
  const [amount, setAmount] = useState<Minor | null>(null);
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [cadence, setCadence] = useState<Cadence>('monthly');
  const [nextDue, setNextDue] = useState(today());
  const [autoPost, setAutoPost] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setName(bill?.name ?? '');
    setKind(bill?.kind ?? 'bill');
    setAmount(bill?.amount ?? null);
    setAccountId(bill?.accountId ?? ledger.accounts.find((a) => !a.archived)?.id ?? '');
    setCategoryId(bill?.categoryId ?? ledger.categories.find((c) => c.kind === 'expense' && c.name === 'Utilities')?.id ?? '');
    setCadence(bill?.cadence ?? 'monthly');
    setNextDue(bill?.nextDue ?? today());
    setAutoPost(bill?.autoPost ?? false);
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Name the bill';
    if (amount == null || amount < 0) e.amount = 'Enter the usual amount (0 if it varies)';
    if (!accountId) e.accountId = 'Choose the account it is paid from';
    if (!categoryId) e.categoryId = 'Choose a category';
    setErrors(e);
    if (Object.keys(e).length) return;
    const row: Bill = {
      id: bill?.id ?? uid(),
      name: name.trim(),
      kind,
      amount: amount ?? 0,
      accountId,
      categoryId,
      cadence,
      anchorDay: fromISO(nextDue).getDate(),
      nextDue,
      autoPost,
      active: bill?.active ?? true,
    };
    await commit([put('bills', row)], { undoable: bill ? 'Bill updated' : 'Bill added' });
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={bill ? 'Edit bill' : 'New bill'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            {bill ? 'Save' : 'Add bill'}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: 'bill', label: 'Bill' }, { value: 'subscription', label: 'Subscription' }]} />
        <Field label="Name" error={errors.name}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'bill' ? 'e.g. House rent' : 'e.g. Netflix'} autoFocus maxLength={60} invalid={!!errors.name} />
        </Field>
        <div className="form-row">
          <Field label="Amount" error={errors.amount} hint="Use 0 for bills that vary">
            <MoneyInput value={amount} onChange={setAmount} invalid={!!errors.amount} />
          </Field>
          <Field label="Repeats">
            <NativeSelect value={cadence} onChange={(v) => setCadence(v as Cadence)} options={(Object.keys(CADENCE_LABEL) as Cadence[]).map((c) => ({ value: c, label: CADENCE_LABEL[c] }))} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Next due" hint={`Repeats on day ${fromISO(nextDue).getDate()}${fromISO(nextDue).getDate() > 28 ? ' (or month end)' : ''}`}>
            <TextInput type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value || toISO(new Date()))} />
          </Field>
          <Field label="Paid from" error={errors.accountId}>
            <NativeSelect value={accountId} onChange={setAccountId} placeholder="Choose" options={ledger.accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name, group: ACCOUNT_TYPE_LABEL[a.type] }))} />
          </Field>
        </div>
        <Field label="Category" error={errors.categoryId}>
          <NativeSelect value={categoryId} onChange={setCategoryId} placeholder="Choose" options={ledger.categories.filter((c) => c.kind === 'expense' && !c.archived).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <label className="toggle-row">
          <span>
            <strong>Record automatically</strong>
            <small>When due, POCKET adds the payment for you. Leave off to confirm each payment.</small>
          </span>
          <Switch checked={autoPost} onChange={setAutoPost} label="Record automatically" />
        </label>
      </div>
    </Sheet>
  );
}

/* ── Debt editor ── */

export function DebtSheet({ open, id, onClose }: { open: boolean; id?: string; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const debt = id ? ledger.debts.find((d) => d.id === id) : undefined;
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [principal, setPrincipal] = useState<Minor | null>(null);
  const [monthly, setMonthly] = useState<Minor | null>(null);
  const [dueDay, setDueDay] = useState('10');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setName(debt?.name ?? '');
    setLender(debt?.lender ?? '');
    setPrincipal(debt?.principal ?? null);
    setMonthly(debt?.monthlyPayment ?? null);
    setDueDay(String(debt?.dueDay ?? 10));
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Name this debt';
    if (!principal || principal <= 0) e.principal = 'Enter how much you owe';
    if (monthly == null || monthly < 0) e.monthly = 'Enter the planned monthly payment';
    const dd = Number(dueDay);
    if (!Number.isInteger(dd) || dd < 1 || dd > 31) e.dueDay = '1–31';
    setErrors(e);
    if (Object.keys(e).length) return;
    const row: Debt = {
      id: debt?.id ?? uid(),
      name: name.trim(),
      lender: lender.trim() || undefined,
      principal: principal!,
      monthlyPayment: monthly ?? 0,
      dueDay: dd,
      active: debt?.active ?? true,
      createdAt: debt?.createdAt ?? now(),
    };
    await commit([put('debts', row)], { undoable: debt ? 'Debt updated' : 'Debt added' });
    onClose();
  };

  const remove = async () => {
    if (!debt) return;
    const ok = await confirm({ title: `Delete “${debt.name}”?`, body: 'Payments stay in your transactions but are no longer linked to this debt.', confirm: 'Delete', danger: true });
    if (!ok) return;
    const linked = ledger.transactions.filter((t) => t.debtId === debt.id).map((t) => put('transactions', { ...t, debtId: undefined }));
    await commit([del('debts', debt.id), ...linked], { undoable: 'Debt deleted' });
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={debt ? 'Edit debt' : 'New debt'}
      size="sm"
      footer={
        <>
          {debt && (
            <Button variant="ghost" icon="trash" onClick={remove}>
              Delete
            </Button>
          )}
          <Button variant="primary" onClick={save}>
            {debt ? 'Save' : 'Add debt'}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Name" error={errors.name}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Loan from Rafi" autoFocus maxLength={60} />
        </Field>
        <Field label="Lender" optional>
          <TextInput value={lender} onChange={(e) => setLender(e.target.value)} placeholder="Person or institution" maxLength={60} />
        </Field>
        <div className="form-row">
          <Field label="Amount owed" error={errors.principal} hint="When you started tracking">
            <MoneyInput value={principal} onChange={setPrincipal} invalid={!!errors.principal} />
          </Field>
          <Field label="Monthly payment" error={errors.monthly}>
            <MoneyInput value={monthly} onChange={setMonthly} invalid={!!errors.monthly} />
          </Field>
        </div>
        <Field label="Due day of month" error={errors.dueDay}>
          <TextInput inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))} />
        </Field>
        <p className="form-note">Record each repayment as an expense linked to this debt. It appears in the Debt section of your monthly plan, not under Expenses.</p>
      </div>
    </Sheet>
  );
}
