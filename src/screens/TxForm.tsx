import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GROUP_LABEL,
  GROUP_OF,
  formatMoney,
  balances,
  suggestedFee,
  transferFee,
  fmtDate,
  nextOccurrence,
  refundableRemaining,
  sortTx,
  today,
  validateTransaction,
  type Minor,
  type Receipt,
  type Transaction,
  type TxType,
} from '../engine';
import { commit, now, put, uid, useApp } from '../data/store';
import { closeTxForm, useUI } from '../data/ui';
import { useIsMobile } from '../lib/hooks';
import { systemCategory } from './Check';
import { Icon } from '../ui/icons';
import { categoryColor } from '../ui/colors';
import { Sheet } from '../ui/overlay';
import { Button, Field, MoneyInput, NativeSelect, Segmented, TextInput, cx, withCur } from '../ui/primitives';

const TYPES: { value: TxType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'refund', label: 'Refund' },
];

const MAX_RECEIPT = 1_500_000;

/** Downscale photos so receipts stay small inside the encrypted database. */
async function readReceipt(file: File): Promise<Receipt> {
  if (file.type.startsWith('image/')) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      return { name: file.name, mime: 'image/jpeg', dataUrl: c.toDataURL('image/jpeg', 0.82) };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (file.size > MAX_RECEIPT) throw new Error('Receipt files must be under 1.5 MB');
  const dataUrl = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  return { name: file.name, mime: file.type || 'application/octet-stream', dataUrl };
}

export function TxFormSheet() {
  const form = useUI((s) => s.txForm);
  const ledger = useApp((s) => s.ledger);
  const mobile = useIsMobile();
  const editing = form.editId ? ledger.transactions.find((t) => t.id === form.editId) : undefined;

  const accounts = ledger.accounts.filter((a) => !a.archived || a.id === editing?.accountId || a.id === editing?.toAccountId);
  const bal = useMemo(() => balances(ledger), [ledger]);
  const hideAmounts = useApp((s) => s.settings.hideAmounts);
  // Show each account's balance in the picker so you can see where money is before choosing.
  const accLabel = (a: { id: string; name: string; type: string }) =>
    hideAmounts ? a.name : `${a.name} · ${formatMoney(a.type === 'credit' ? -(bal.get(a.id) ?? 0) : bal.get(a.id) ?? 0)}${a.type === 'credit' ? ' owed' : ''}`;
  const lastAccount = useMemo(() => sortTx(ledger.transactions)[0]?.accountId, [ledger.transactions]);

  const [type, setType] = useState<TxType>('expense');
  const [amount, setAmount] = useState<Minor | null>(null);
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [date, setDate] = useState(today());
  const [description, setDescription] = useState('');
  const [merchant, setMerchant] = useState('');
  const [refundOf, setRefundOf] = useState('');
  const [link, setLink] = useState(''); // 'bill:<id>' | 'debt:<id>' | ''
  const [receipt, setReceipt] = useState<Receipt | undefined>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [more, setMore] = useState(false);
  const [fee, setFee] = useState<Minor | null>(null);
  const [feeTouched, setFeeTouched] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!form.open) return;
    const p = form.preset ?? {};
    const e = editing;
    setType(e?.type ?? p.type ?? (p.refundOf ? 'refund' : 'expense'));
    setAmount(e?.amount ?? p.amount ?? null);
    const defAcc = p.accountId ?? lastAccount ?? accounts[0]?.id ?? '';
    setAccountId(e?.accountId ?? defAcc);
    setToAccountId(e?.toAccountId ?? '');
    setCategoryId(e?.categoryId ?? p.categoryId ?? '');
    setDate(e?.date ?? today());
    setDescription(e?.description ?? '');
    setMerchant(e?.merchant ?? '');
    setRefundOf(e?.refundOf ?? p.refundOf ?? '');
    setLink(e?.billId ? `bill:${e.billId}` : e?.debtId ? `debt:${e.debtId}` : p.billId ? `bill:${p.billId}` : p.debtId ? `debt:${p.debtId}` : '');
    setReceipt(e?.receipt);
    setFee(null);
    setFeeTouched(false);
    setErrors({});
    setMore(!!(e?.merchant || e?.receipt || e?.billId || e?.debtId));
    if (p.refundOf) {
      const o = ledger.transactions.find((t) => t.id === p.refundOf);
      if (o) {
        setAccountId(o.accountId);
        setAmount(refundableRemaining(o, ledger.transactions));
        setDescription(`Refund: ${o.description || o.merchant || 'purchase'}`);
        setMerchant(o.merchant ?? '');
      }
    }
    if (p.billId) {
      const b = ledger.bills.find((x) => x.id === p.billId);
      if (b) {
        setAmount(b.amount || null);
        setAccountId(b.accountId);
        setCategoryId(b.categoryId);
        setDescription(b.name);
      }
    }
    if (p.debtId) {
      const d = ledger.debts.find((x) => x.id === p.debtId);
      if (d) {
        setAmount(d.monthlyPayment || null);
        setDescription(`Payment: ${d.name}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.open, form.editId]);

  // Suggest the usual cash-out charge (bKash/Nagad/Rocket → Cash) until the user edits it.
  const fromAcc = ledger.accounts.find((a) => a.id === accountId);
  const toAcc = ledger.accounts.find((a) => a.id === toAccountId);
  useEffect(() => {
    if (feeTouched || editing || type !== 'transfer' || !fromAcc || !toAcc || !amount) return;
    const f = suggestedFee(fromAcc.type, toAcc.type, amount);
    setFee(f > 0 ? f : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, accountId, toAccountId, amount, feeTouched]);

  const cats = ledger.categories.filter((c) => c.kind === (type === 'income' ? 'income' : 'expense') && (!c.archived || c.id === categoryId));
  const refundables = useMemo(
    () =>
      sortTx(ledger.transactions)
        .filter((t) => t.type === 'expense' && (refundableRemaining(t, ledger.transactions, editing?.id) > 0 || t.id === refundOf))
        .slice(0, 80),
    [ledger.transactions, editing?.id, refundOf],
  );

  const build = (): Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'> => {
    const [lk, lid] = link.split(':');
    return {
      type,
      amount: amount ?? 0,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : undefined,
      categoryId: type === 'income' || type === 'expense' ? categoryId || undefined : undefined,
      date,
      description: description.trim(),
      merchant: merchant.trim() || undefined,
      receipt,
      refundOf: type === 'refund' ? refundOf || undefined : undefined,
      billId: type === 'expense' && lk === 'bill' ? lid : undefined,
      debtId: type === 'expense' && lk === 'debt' ? lid : undefined,
    };
  };

  const save = async (again: boolean) => {
    const draft = build();
    const errs = validateTransaction({ ...draft, id: editing?.id }, ledger);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    const stamp = now();
    const row: Transaction = editing
      ? { ...draft, id: editing.id, createdAt: editing.createdAt, updatedAt: stamp }
      : { ...draft, id: uid(), createdAt: stamp, updatedAt: stamp };
    // Strip undefined so storage stays tidy.
    Object.keys(row).forEach((k) => (row as any)[k] === undefined && delete (row as any)[k]);
    const ops = [put('transactions', row)];
    // Transfer fee (e.g. cash-out charge) is real spending from the source account.
    if (!editing && row.type === 'transfer' && fee && fee > 0) {
      const sc = systemCategory(ledger, 'fees');
      const f = transferFee(row, fee, { id: uid(), stamp, categoryId: sc.id, toName: toAcc?.name });
      if (f) ops.push(...sc.ops, put('transactions', f));
    }
    // Paying a bill's current occurrence advances its schedule.
    if (!editing && row.billId) {
      const b = ledger.bills.find((x) => x.id === row.billId);
      if (b && row.date >= b.nextDue.slice(0, 7) + '-01' && b.nextDue <= addMonthEnd(row.date)) {
        ops.push(put('bills', { ...b, nextDue: nextOccurrence(b.nextDue, b.cadence, b.anchorDay) }));
      }
    }
    try {
      await commit(ops, { undoable: editing ? 'Transaction updated' : 'Transaction added' });
      if (again) {
        setAmount(null);
        setFee(null);
        setFeeTouched(false);
        setDescription('');
        setMerchant('');
        setReceipt(undefined);
        setLink('');
      } else closeTxForm();
    } finally {
      setSaving(false);
    }
  };

  const title = editing ? 'Edit transaction' : 'New transaction';
  const origin = type === 'refund' && refundOf ? ledger.transactions.find((t) => t.id === refundOf) : undefined;

  return (
    <Sheet
      open={form.open}
      onClose={closeTxForm}
      title={title}
      material="elevated"
      footer={
        <>
          {!editing && !mobile && (
            <Button variant="ghost" onClick={() => save(true)} disabled={saving}>
              Save & add another
            </Button>
          )}
          <Button variant="primary" onClick={() => save(false)} loading={saving}>
            {editing ? 'Save changes' : 'Add transaction'}
          </Button>
        </>
      }
    >
      <form
        className="txf"
        onSubmit={(e) => {
          e.preventDefault();
          save(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(false);
        }}
      >
        <Segmented label="Transaction type" value={type} onChange={(v) => { setType(v); setCategoryId(''); setErrors({}); }} options={TYPES} />

        <div className={cx('txf-amount', `txf-${type}`, errors.amount && 'has-error')}>
          <MoneyInput value={amount} onChange={setAmount} large autoFocus={!editing} invalid={!!errors.amount} />
          {errors.amount && <p className="field-error">{errors.amount}</p>}
        </div>

        {type === 'refund' && (
          <Field label="Refund for" error={errors.refundOf} hint={origin ? <>{withCur(formatMoney(refundableRemaining(origin, ledger.transactions, editing?.id)))} still refundable</> : 'Linking keeps the purchase and refund together'} optional>
            <NativeSelect
              value={refundOf}
              onChange={(v) => {
                setRefundOf(v);
                const o = ledger.transactions.find((t) => t.id === v);
                if (o) setAccountId(o.accountId);
              }}
              options={[{ value: '', label: 'Not linked' }, ...refundables.map((t) => ({ value: t.id, label: `${fmtDate(t.date)} · ${t.description || t.merchant || 'Purchase'} · ${formatMoney(t.amount)}` }))]}
            />
          </Field>
        )}

        <div className="txf-row">
          <Field label={type === 'transfer' ? 'From' : type === 'income' || type === 'refund' ? 'To account' : 'Account'} error={errors.accountId}>
            <NativeSelect
              value={accountId}
              onChange={setAccountId}
              placeholder="Choose account"
              invalid={!!errors.accountId}
              options={accounts.map((a) => ({ value: a.id, label: accLabel(a), group: GROUP_LABEL[GROUP_OF[a.type]] }))}
            />
          </Field>
          {type === 'transfer' ? (
            <Field label="To" error={errors.toAccountId}>
              <NativeSelect
                value={toAccountId}
                onChange={setToAccountId}
                placeholder="Choose account"
                invalid={!!errors.toAccountId}
                options={accounts.filter((a) => a.id !== accountId).map((a) => ({ value: a.id, label: accLabel(a), group: GROUP_LABEL[GROUP_OF[a.type]] }))}
              />
            </Field>
          ) : (
            <Field label="Date" error={errors.date}>
              <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} max="2100-12-31" />
            </Field>
          )}
        </div>
        {type === 'transfer' && (
          <>
            <p className="txf-note">
              <Icon name="swap" size={14} /> Transfers move money between your accounts. They are never counted as income or spending. Paying a credit card bill is a transfer to the card.
            </p>
            <div className="txf-row">
              <Field label="Date" error={errors.date}>
                <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              {!editing && (
                <Field label="Fee / charge" optional hint="Cash-out or bank charge · counted as spending">
                  <MoneyInput
                    value={fee}
                    onChange={(v) => {
                      setFee(v);
                      setFeeTouched(true);
                    }}
                  />
                </Field>
              )}
            </div>
          </>
        )}

        {(type === 'income' || type === 'expense') && (
          <Field label="Category" error={errors.categoryId} optional>
            <div className="chips" role="radiogroup" aria-label="Category">
              {cats.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  role="radio"
                  aria-checked={categoryId === c.id}
                  className={cx('chip', categoryId === c.id && 'is-active')}
                  style={{ '--g': categoryColor(c) } as React.CSSProperties}
                  onClick={() => setCategoryId(categoryId === c.id ? '' : c.id)}
                >
                  <Icon name={c.icon} size={14} />
                  {c.name}
                </button>
              ))}
            </div>
          </Field>
        )}

        <Field label="Description" error={errors.description}>
          <TextInput value={description} onChange={(e) => setDescription(e.target.value)} placeholder={type === 'income' ? 'e.g. July salary' : 'e.g. Lunch with team'} maxLength={140} />
        </Field>

        {!more ? (
          <button type="button" className="txf-more" onClick={() => setMore(true)}>
            <Icon name="plus" size={14} /> Merchant, receipt, bill or debt link
          </button>
        ) : (
          <>
            <div className="txf-row">
              <Field label="Merchant" optional>
                <TextInput value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Shwapno" maxLength={80} />
              </Field>
              {type === 'expense' && (ledger.bills.length > 0 || ledger.debts.length > 0) && (
                <Field label="Counts toward" optional error={errors.billId || errors.debtId}>
                  <NativeSelect
                    value={link}
                    onChange={(v) => {
                      setLink(v);
                      const [k, id] = v.split(':');
                      if (k === 'bill') {
                        const b = ledger.bills.find((x) => x.id === id);
                        if (b) {
                          if (!categoryId) setCategoryId(b.categoryId);
                          if (!description) setDescription(b.name);
                          if (amount == null && b.amount) setAmount(b.amount);
                        }
                      }
                    }}
                    options={[
                      { value: '', label: 'Nothing' },
                      ...ledger.bills.filter((b) => b.active || `bill:${b.id}` === link).map((b) => ({ value: `bill:${b.id}`, label: b.name, group: 'Bills & subscriptions' })),
                      ...ledger.debts.filter((d) => d.active || `debt:${d.id}` === link).map((d) => ({ value: `debt:${d.id}`, label: d.name, group: 'Debt payments' })),
                    ]}
                  />
                </Field>
              )}
            </div>
            <Field label="Receipt" optional>
              {receipt ? (
                <div className="receipt-chip">
                  {receipt.mime.startsWith('image/') ? <img src={receipt.dataUrl} alt="" /> : <Icon name="file" size={18} />}
                  <span>{receipt.name}</span>
                  <button type="button" className="icon-btn icon-btn-sm" aria-label="Remove receipt" onClick={() => setReceipt(undefined)}>
                    <Icon name="close" size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <Button type="button" variant="secondary" size="sm" icon="receipt" onClick={() => fileRef.current?.click()}>
                    Attach photo or PDF
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*,application/pdf"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        setReceipt(await readReceipt(f));
                      } catch (err) {
                        setErrors((x) => ({ ...x, receipt: String((err as Error).message) }));
                      }
                    }}
                  />
                  {errors.receipt && <p className="field-error">{errors.receipt}</p>}
                </>
              )}
            </Field>
          </>
        )}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function addMonthEnd(d: string): string {
  const [y, m] = d.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${d.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}
