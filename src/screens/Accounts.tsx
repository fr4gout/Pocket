import { useEffect, useMemo, useState } from 'react';
import {
  ACCOUNT_TYPE_LABEL,
  addDays,
  balanceSeries,
  balances,
  creditStatus,
  deletionBlockers,
  GROUP_LABEL,
  GROUP_OF,
  GROUP_ORDER,
  netWorth,
  sortTx,
  summarize,
  today,
  type Account,
  type AccountType,
  type Minor,
} from '../engine';
import { commit, del, now, put, uid, updateSettings, useApp } from '../data/store';
import { openTxForm, usePeriod } from '../data/ui';
import { navigate, useRoute } from '../lib/hooks';
import { LineChart, Spark } from '../ui/charts';
import { ACCOUNT_ICON, Icon } from '../ui/icons';
import { ACCOUNT_COLOR } from '../ui/colors';
import { Menu, Sheet, useConfirm, useMenu } from '../ui/overlay';
import { Badge, Button, Card, Empty, Field, Glyph, IconButton, Money, MoneyInput, PageHeader, Progress, SectionHead, Stat, TextInput, cx } from '../ui/primitives';
import { TxRow } from './Transactions';
import { BANKISH, BankList } from '../data/banks';
import { CheckNudge, UpdateBalanceSheet, checkAge, checkLabel, CHECK_EVERY } from './Check';

const TYPES = Object.keys(ACCOUNT_TYPE_LABEL) as AccountType[];

export function Accounts() {
  const [path] = useRoute();
  const sub = path.split('/')[2];
  const [sheet, setSheet] = useState<{ open: boolean; id?: string }>({ open: sub === 'new' });
  useEffect(() => {
    if (sub === 'new') {
      setSheet({ open: true });
      navigate('/accounts');
    }
  }, [sub]);
  if (sub && sub !== 'new') return <AccountDetail id={sub} onEdit={() => setSheet({ open: true, id: sub })} sheet={sheet} closeSheet={() => setSheet({ open: false })} />;
  return <AccountList onNew={() => setSheet({ open: true })} sheet={sheet} closeSheet={() => setSheet({ open: false })} />;
}

function AccountList({ onNew, sheet, closeSheet }: { onNew: () => void; sheet: { open: boolean; id?: string }; closeSheet: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const [showArchived, setShowArchived] = useState(false);
  const [updating, setUpdating] = useState<Account | null>(null);
  const t0 = today();
  const bal = useMemo(() => balances(ledger), [ledger]);
  const nw = useMemo(() => netWorth(ledger), [ledger]);
  const sparks = useMemo(() => {
    const out = new Map<string, number[]>();
    for (const a of ledger.accounts) {
      const s = balanceSeries({ accounts: [a], transactions: ledger.transactions.filter((t) => t.accountId === a.id || t.toAccountId === a.id) }, { from: addDays(t0, -29), to: t0 });
      out.set(a.id, s.map((p) => p.value));
    }
    return out;
  }, [ledger, t0]);

  const visible = ledger.accounts.filter((a) => showArchived || !a.archived).sort((a, b) => a.sort - b.sort);
  const checkedAt = useApp((s) => s.settings.checkedAt);
  const groups = GROUP_ORDER.map((g) => {
    const items = visible.filter((a) => GROUP_OF[a.type] === g);
    const total = items.filter((a) => !a.archived).reduce((sum, a) => sum + (bal.get(a.id) ?? 0), 0);
    return { key: g, label: GROUP_LABEL[g], items, total };
  }).filter((g) => g.items.length);
  const archivedCount = ledger.accounts.filter((a) => a.archived).length;

  return (
    <div className="page">
      <PageHeader
        title="Accounts"
        sub="Balances are tracked manually. POCKET never connects to your bank."
        actions={
          <>
            {ledger.accounts.length > 0 && (
              <Button variant="secondary" icon="scale" onClick={() => navigate('/check')}>
                Balance check
              </Button>
            )}
            <Button variant="primary" icon="plus" onClick={onNew}>
              Add account
            </Button>
          </>
        }
      />
      {ledger.accounts.length === 0 ? (
        <Empty icon="wallet" watermark title="No accounts yet" body="Add cash, a bank account, bKash, Nagad, Rocket, savings or a credit card." action={<Button variant="primary" icon="plus" onClick={onNew}>Add account</Button>} />
      ) : (
        <>
          <section className="card mat-solid stat-row">
            <Stat label="Net worth" value={<Money value={nw.net} decimals="never" />} />
            <Stat label="Assets" value={<Money value={nw.assets} decimals="never" />} />
            <Stat label="Owed" value={<Money value={nw.liabilities} decimals="never" />} sub="Credit cards & negative balances" />
          </section>
          <CheckNudge />
          {groups.map((g) => (
            <section key={g.key} className="acc-group">
              <h2 className="group-label group-label-total">
                <span>{g.label}</span>
                <Money value={g.key === 'credit' ? -g.total : g.total} decimals="never" className={g.key === 'credit' && g.total < 0 ? 'is-neg' : undefined} />
              </h2>
              <div className="acc-grid stagger">
                {g.items.map((a) => {
                  const b = bal.get(a.id) ?? 0;
                  const cs = a.type === 'credit' ? creditStatus(a, b) : null;
                  return (
                    <div
                      key={a.id}
                      role="link"
                      tabIndex={0}
                      aria-label={`${a.name} details`}
                      onClick={() => navigate(`/accounts/${a.id}`)}
                      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && navigate(`/accounts/${a.id}`)}
                      className={cx('card mat-solid acc-card', a.archived && 'is-muted')}
                    >
                      <div className="acc-card-top">
                        <Glyph icon={ACCOUNT_ICON[a.type]} color={ACCOUNT_COLOR[a.type]} />
                        <span className="acc-card-name">
                          {a.name}
                          <small>
                            {ACCOUNT_TYPE_LABEL[a.type]}
                            {a.label ? ` · ${a.label}` : ''}
                          </small>
                        </span>
                        {a.archived && <Badge>Archived</Badge>}
                      </div>
                      <div className="acc-card-bottom">
                        <div>
                          <span className="acc-card-label">{cs ? 'Owed' : 'Balance'}</span>
                          <Money value={cs ? cs.owed : b} className={`acc-card-bal${cs ? (cs.owed > 0 ? ' is-neg' : '') : b < 0 ? ' is-neg' : ''}`} />
                        </div>
                        <Spark values={sparks.get(a.id) ?? []} />
                      </div>
                      {!a.archived && (() => {
                        const age = checkAge(checkedAt, a, t0);
                        return <span className={cx('acc-check', (age == null || age >= CHECK_EVERY) && 'is-due')}>{checkLabel(age)}</span>;
                      })()}
                      {cs && cs.limit > 0 && (
                        <div className="acc-card-credit">
                          <Progress value={cs.utilisation} thin state={cs.utilisation > 0.9 ? 'over' : cs.utilisation > 0.5 ? 'near' : 'ok'} label="Credit used" />
                          <span>
                            <Money value={cs.available} decimals="never" /> available of <Money value={cs.limit} decimals="never" />
                          </span>
                        </div>
                      )}
                      {!a.archived && <QuickActions account={a} onUpdate={() => setUpdating(a)} />}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {archivedCount > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? 'Hide' : 'Show'} {archivedCount} archived
            </Button>
          )}
        </>
      )}
      <AccountSheet open={sheet.open} id={sheet.id} onClose={closeSheet} />
      <UpdateBalanceSheet open={!!updating} account={updating ?? undefined} onClose={() => setUpdating(null)} />
    </div>
  );
}

/** One-tap actions on an account: money in, spent, update balance. */
function QuickActions({ account, onUpdate }: { account: Account; onUpdate: () => void }) {
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  const card = account.type === 'credit';
  return (
    <div className="acc-quick" onKeyDown={(e) => e.stopPropagation()}>
      <button type="button" className="acc-quick-btn is-in" onClick={stop(() => openTxForm(card ? { type: 'transfer', toAccountId: account.id } : { type: 'income', accountId: account.id }))}>
        <Icon name="plus" size={15} />
        {card ? 'Pay card' : 'Money in'}
      </button>
      <button type="button" className="acc-quick-btn is-out" onClick={stop(() => openTxForm({ type: 'expense', accountId: account.id }))}>
        <Icon name="minus" size={15} />
        Spent
      </button>
      <button type="button" className="acc-quick-btn" onClick={stop(onUpdate)}>
        <Icon name="scale" size={15} />
        Update
      </button>
    </div>
  );
}

function AccountDetail({ id, onEdit, sheet, closeSheet }: { id: string; onEdit: () => void; sheet: { open: boolean; id?: string }; closeSheet: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const { range } = usePeriod();
  const m = useMenu();
  const confirm = useConfirm();
  const [updating, setUpdating] = useState(false);
  const checkedAt = useApp((s) => s.settings.checkedAt);
  const a = ledger.accounts.find((x) => x.id === id);
  const t0 = today();
  const data = useMemo(() => {
    if (!a) return null;
    const txs = ledger.transactions.filter((t) => t.accountId === id || t.toAccountId === id);
    const b = balances(ledger).get(id) ?? 0;
    const series = balanceSeries({ accounts: [a], transactions: txs }, { from: addDays(t0, -89), to: t0 });
    const sum = summarize(txs.filter((t) => t.accountId === id), range);
    let inflow = 0;
    let outflow = 0;
    for (const t of txs) {
      if (t.date < range.from || t.date > range.to) continue;
      if (t.type === 'transfer') {
        if (t.toAccountId === id) inflow += t.amount;
        if (t.accountId === id) outflow += t.amount;
      }
    }
    return { txs: sortTx(txs), b, series, sum, inflow, outflow };
  }, [a, ledger, id, range, t0]);

  if (!a || !data) {
    return (
      <div className="page">
        <Empty icon="wallet" title="Account not found" action={<Button onClick={() => navigate('/accounts')}>Back to accounts</Button>} />
      </div>
    );
  }
  const cs = a.type === 'credit' ? creditStatus(a, data.b) : null;

  const remove = async () => {
    const blockers = deletionBlockers(ledger, 'account', a.id);
    if (blockers.length) {
      const ok = await confirm({
        title: 'This account is in use',
        body: (
          <>
            {blockers.join('. ')}. Archive it instead to hide it while keeping your history intact.
          </>
        ),
        confirm: 'Archive account',
      });
      if (ok) await commit([put('accounts', { ...a, archived: true })], { undoable: 'Account archived' });
      return;
    }
    const ok = await confirm({ title: `Delete ${a.name}?`, body: 'This account has no transactions. It will be removed.', confirm: 'Delete', danger: true });
    if (!ok) return;
    await commit([del('accounts', a.id)], { undoable: 'Account deleted' });
    navigate('/accounts');
  };

  return (
    <div className="page">
      <PageHeader
        back={() => navigate('/accounts')}
        title={a.name}
        sub={
          <>
            {ACCOUNT_TYPE_LABEL[a.type]}
            {a.label ? ` · ${a.label}` : ''}
            {a.archived ? ' · Archived' : ''}
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon="scale" onClick={() => setUpdating(true)}>
              Update balance
            </Button>
            <IconButton icon="more" label="Account actions" variant="secondary" onClick={(e) => m.openFrom(e.currentTarget)} />
          </>
        }
      />
      <section className="hero hero-compact tex-grain">
        <div className="hero-main">
          <span className="hero-label">{cs ? 'Outstanding balance' : 'Current balance'}</span>
          <Money value={cs ? cs.owed : data.b} animate className="hero-balance" />
          <div className="hero-sub">
            {cs ? (
              <>
                <span>
                  Limit <Money value={cs.limit} decimals="never" />
                </span>
                <span>
                  Available <Money value={cs.available} decimals="never" />
                </span>
                <span>{Math.round(cs.utilisation * 100)}% used</span>
              </>
            ) : (
              <>
                <span>
                  Opening balance <Money value={a.openingBalance} />
                </span>
                <span>{checkLabel(checkAge(checkedAt, a, t0))}</span>
              </>
            )}
          </div>
        </div>
        <div className="hero-chart">
          <LineChart label={`${a.name} balance, last 90 days`} height={110} series={[{ name: 'Balance', points: data.series, style: 'accent', area: true }]} />
        </div>
      </section>
      <section className="acc-actions-big">
        {cs ? (
          <button type="button" className="big-action is-in" onClick={() => openTxForm({ type: 'transfer', toAccountId: a.id, amount: cs.owed || undefined })}>
            <Icon name="swap" size={20} />
            <span>Pay card</span>
          </button>
        ) : (
          <button type="button" className="big-action is-in" onClick={() => openTxForm({ type: 'income', accountId: a.id })}>
            <Icon name="plus" size={20} />
            <span>Money in</span>
          </button>
        )}
        <button type="button" className="big-action is-out" onClick={() => openTxForm({ type: 'expense', accountId: a.id })}>
          <Icon name="minus" size={20} />
          <span>Spent</span>
        </button>
        <button type="button" className="big-action" onClick={() => openTxForm({ type: 'transfer', accountId: a.id })}>
          <Icon name="swap" size={20} />
          <span>Move</span>
        </button>
        <button type="button" className="big-action" onClick={() => setUpdating(true)}>
          <Icon name="scale" size={20} />
          <span>Update</span>
        </button>
      </section>
      {cs && <p className="form-note">Purchases on this card are spending. Paying the bill from a bank or wallet is a transfer, so it's never counted twice.</p>}
      <section className="card mat-solid stat-row">
        <Stat glyph="+" tone="pos" label={cs ? 'Refunds' : 'Income'} value={<Money value={cs ? data.sum.refunds : data.sum.income} decimals="never" />} sub="this period" />
        <Stat glyph="−" tone="neg" label={cs ? 'Purchases' : 'Spending'} value={<Money value={data.sum.grossExpense} decimals="never" />} sub="this period" />
        <Stat glyph="↔" tone="xfer" label={cs ? 'Repaid' : 'Transfers in / out'} value={cs ? <Money value={data.inflow} decimals="never" /> : <><Money value={data.inflow} decimals="never" /> / <Money value={data.outflow} decimals="never" /></>} sub="this period" />
      </section>
      <Card pad={false}>
        <div className="card-pad-h">
          <SectionHead title="Activity" sub={`${data.txs.length} transactions`} />
        </div>
        {data.txs.length ? (
          <div className="tx-list">
            {data.txs.slice(0, 50).map((t) => (
              <TxRow key={t.id} t={t} ledger={ledger} />
            ))}
          </div>
        ) : (
          <div className="card-pad-h">
            <p className="muted-note">No transactions on this account yet.</p>
          </div>
        )}
      </Card>
      <Menu
        anchor={m.anchor}
        onClose={m.close}
        items={[
          { label: 'Update balance', icon: 'scale', onSelect: () => setUpdating(true) },
          { label: 'Edit account', icon: 'edit', onSelect: onEdit },
          { label: a.archived ? 'Unarchive' : 'Archive', icon: 'archive', onSelect: () => commit([put('accounts', { ...a, archived: !a.archived })], { undoable: a.archived ? 'Account restored' : 'Account archived' }) },
          'sep',
          { label: 'Delete account', icon: 'trash', danger: true, onSelect: remove },
        ]}
      />
      <AccountSheet open={sheet.open} id={sheet.id} onClose={closeSheet} />
      <UpdateBalanceSheet open={updating} account={a} onClose={() => setUpdating(false)} />
    </div>
  );
}

export function AccountSheet({ open, id, onClose }: { open: boolean; id?: string; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const checkedAt = useApp((s) => s.settings.checkedAt);
  const acc = id ? ledger.accounts.find((a) => a.id === id) : undefined;
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [opening, setOpening] = useState<Minor | null>(null);
  const [limit, setLimit] = useState<Minor | null>(null);
  const [label, setLabel] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setName(acc?.name ?? '');
    setType(acc?.type ?? 'bank');
    // Cards are entered as "amount owed" (positive) and stored negative.
    setOpening(acc ? (acc.type === 'credit' ? -acc.openingBalance : acc.openingBalance) : null);
    setLimit(acc?.creditLimit ?? null);
    setLabel(acc?.label ?? '');
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Name this account';
    if (ledger.accounts.some((a) => a.id !== acc?.id && a.name.trim().toLowerCase() === name.trim().toLowerCase())) e.name = 'You already have an account with this name';
    if (type === 'credit' && (!limit || limit <= 0)) e.limit = 'Enter the credit limit';
    if (/\d{8,}/.test(label.replace(/\s/g, ''))) e.label = 'Use only the last 4 digits — never a full number';
    setErrors(e);
    if (Object.keys(e).length) return;
    const row: Account = {
      id: acc?.id ?? uid(),
      name: name.trim(),
      type,
      openingBalance: type === 'credit' ? -(opening ?? 0) : opening ?? 0,
      creditLimit: type === 'credit' ? limit ?? 0 : undefined,
      label: label.trim() || undefined,
      archived: acc?.archived ?? false,
      createdAt: acc?.createdAt ?? now(),
      sort: acc?.sort ?? ledger.accounts.length,
    };
    if (row.creditLimit === undefined) delete row.creditLimit;
    if (!row.label) delete row.label;
    await commit([put('accounts', row)], { undoable: acc ? 'Account updated' : 'Account added' });
    if (!acc) await updateSettings({ checkedAt: { ...(checkedAt ?? {}), [row.id]: now() } });
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={acc ? 'Edit account' : 'New account'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            {acc ? 'Save' : 'Add account'}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Type">
          <div className="type-grid" role="radiogroup" aria-label="Account type">
            {TYPES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={type === t} className={cx('type-tile', type === t && 'is-active')} onClick={() => setType(t)}>
                <Glyph icon={ACCOUNT_ICON[t]} size="sm" color={ACCOUNT_COLOR[t]} />
                <span>{ACCOUNT_TYPE_LABEL[t]}</span>
              </button>
            ))}
          </div>
        </Field>
        <Field label={type === 'bank' ? 'Bank name' : type === 'credit' ? 'Card name' : 'Name'} error={errors.name} hint={BANKISH.has(type) ? 'Type any name or pick your bank from the list' : undefined}>
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            list={BANKISH.has(type) ? 'bd-banks' : undefined}
            placeholder={type === 'bkash' ? 'bKash personal' : type === 'nagad' ? 'Nagad' : type === 'rocket' ? 'Rocket' : type === 'cash' ? 'Wallet' : type === 'credit' ? 'e.g. City Bank Amex' : type === 'savings' ? 'e.g. BRAC Bank DPS' : 'e.g. Dutch-Bangla Bank (DBBL)'}
            maxLength={40}
            invalid={!!errors.name}
          />
        </Field>
        <BankList />
        <div className="form-row">
          <Field label={type === 'credit' ? 'Currently owed' : 'Opening balance'} hint={acc ? 'Changing this shifts the whole history' : 'What the account holds today'}>
            <MoneyInput value={opening} onChange={setOpening} allowNegative={type !== 'credit'} />
          </Field>
          {type === 'credit' ? (
            <Field label="Credit limit" error={errors.limit}>
              <MoneyInput value={limit} onChange={setLimit} invalid={!!errors.limit} />
            </Field>
          ) : (
            <Field label="Label" optional error={errors.label} hint="e.g. last 4 digits">
              <TextInput value={label} onChange={(e) => setLabel(e.target.value)} placeholder="•• 1234" maxLength={20} />
            </Field>
          )}
        </div>
        {type === 'credit' && (
          <Field label="Label" optional error={errors.label} hint="Last 4 digits only">
            <TextInput value={label} onChange={(e) => setLabel(e.target.value)} placeholder="•• 1234" maxLength={20} />
          </Field>
        )}
        <p className="form-note">Never enter passwords, PINs, OTPs or full card numbers. POCKET doesn't need them and won't store them.</p>
      </div>
    </Sheet>
  );
}

