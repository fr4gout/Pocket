import { useDeferredValue, useMemo, useState } from 'react';
import {
  ACCOUNT_TYPE_LABEL,
  fmtDate,
  formatMoney,
  refundableRemaining,
  refundedAmount,
  sortTx,
  summarize,
  type Ledger,
  type Transaction,
  type TxType,
} from '../engine';
import { commit, del, now, put, useApp } from '../data/store';
import { editTx, openTxForm, showTx, usePeriod, useUI, setUI } from '../data/ui';
import { useIsMobile } from '../lib/hooks';
import { Icon } from '../ui/icons';
import { Menu, Sheet, useConfirm, useMenu, NativeSelect } from '../ui/overlay';
import { Button, Empty, Glyph, Money, withCur, PageHeader, Segmented, TextInput, TxAmount, cx } from '../ui/primitives';
import { PeriodSwitch } from './Shell';
import { categoryColor } from '../ui/colors';

export function txTitle(t: Transaction, l: Pick<Ledger, 'accounts' | 'categories'>): string {
  if (t.description) return t.description;
  if (t.merchant) return t.merchant;
  if (t.type === 'transfer') {
    const a = l.accounts.find((x) => x.id === t.accountId)?.name ?? '?';
    const b = l.accounts.find((x) => x.id === t.toAccountId)?.name ?? '?';
    return `${a} → ${b}`;
  }
  if (t.type === 'refund') return 'Refund';
  return l.categories.find((c) => c.id === t.categoryId)?.name ?? (t.type === 'income' ? 'Income' : 'Expense');
}

export function txIcon(t: Transaction, l: Pick<Ledger, 'categories'>): string {
  if (t.type === 'transfer') return 'swap';
  if (t.type === 'refund') return 'refund';
  return l.categories.find((c) => c.id === t.categoryId)?.icon ?? (t.type === 'income' ? 'arrowDown' : 'tag');
}

export function txColor(t: Transaction, l: Pick<Ledger, 'categories'>): string {
  if (t.type === 'transfer') return 'var(--xfer)';
  if (t.type === 'refund') return 'var(--refund)';
  return categoryColor(l.categories.find((c) => c.id === t.categoryId));
}

export function TxRow({ t, ledger, onContext, compact }: { t: Transaction; ledger: Ledger; onContext?: (e: React.MouseEvent, t: Transaction) => void; compact?: boolean }) {
  const acc = ledger.accounts.find((a) => a.id === t.accountId);
  const to = t.toAccountId ? ledger.accounts.find((a) => a.id === t.toAccountId) : undefined;
  const cat = ledger.categories.find((c) => c.id === t.categoryId);
  const meta = [
    t.type === 'transfer' ? `${acc?.name ?? '?'} → ${to?.name ?? '?'}` : acc?.name,
    t.type !== 'transfer' && t.type !== 'refund' ? cat?.name : t.type === 'refund' ? 'Refund' : null,
  ].filter(Boolean);
  return (
    <button className={cx('tx-row', compact && 'tx-row-compact')} onClick={() => showTx(t.id)} onContextMenu={onContext ? (e) => onContext(e, t) : undefined}>
      <Glyph icon={txIcon(t, ledger)} size={compact ? 'sm' : 'md'} color={txColor(t, ledger)} />
      <span className="tx-main">
        <span className="tx-title">
          {txTitle(t, ledger)}
          {t.receipt && <Icon name="receipt" size={12} className="tx-flag" aria-label="Has receipt" />}
          {(t.billId || t.debtId) && <span className="tx-tag">{t.billId ? 'Bill' : 'Debt'}</span>}
        </span>
        <span className="tx-meta">{meta.join(' · ')}</span>
      </span>
      <span className="tx-side">
        <TxAmount type={t.type} amount={t.amount} />
        {!compact && <span className="tx-date">{fmtDate(t.date, 'relative')}</span>}
      </span>
    </button>
  );
}

type Filter = 'all' | TxType;

export function Transactions() {
  const ledger = useApp((s) => s.ledger);
  const mobile = useIsMobile();
  const { range } = usePeriod();
  const [scope, setScope] = useState<'period' | 'all'>('period');
  const [filter, setFilter] = useState<Filter>('all');
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim().toLowerCase());
  const menu = useMenu();
  const [menuTx, setMenuTx] = useState<Transaction | null>(null);
  const confirm = useConfirm();

  const list = useMemo(() => {
    let xs = sortTx(ledger.transactions);
    if (scope === 'period') xs = xs.filter((t) => t.date >= range.from && t.date <= range.to);
    if (filter !== 'all') xs = xs.filter((t) => t.type === filter);
    if (account) xs = xs.filter((t) => t.accountId === account || t.toAccountId === account);
    if (category) xs = xs.filter((t) => t.categoryId === category);
    if (query) {
      const cats = new Map(ledger.categories.map((c) => [c.id, c.name.toLowerCase()]));
      const accs = new Map(ledger.accounts.map((a) => [a.id, a.name.toLowerCase()]));
      xs = xs.filter((t) =>
        [t.description, t.merchant ?? '', cats.get(t.categoryId ?? '') ?? '', accs.get(t.accountId ?? '') ?? '', (t.amount / 100).toString()]
          .join(' ')
          .toLowerCase()
          .includes(query),
      );
    }
    return xs;
  }, [ledger, scope, range.from, range.to, filter, account, category, query]);

  const groups = useMemo(() => {
    const g: { date: string; items: Transaction[]; net: number }[] = [];
    for (const t of list) {
      const last = g[g.length - 1];
      const d = t.type === 'income' || t.type === 'refund' ? t.amount : t.type === 'expense' ? -t.amount : 0;
      if (last && last.date === t.date) {
        last.items.push(t);
        last.net += d;
      } else g.push({ date: t.date, items: [t], net: d });
    }
    return g;
  }, [list]);

  const totals = useMemo(() => summarize(list, { from: '0000-01-01', to: '9999-12-31' }), [list]);
  const [limit, setLimit] = useState(60);
  let shown = 0;

  const remove = async (t: Transaction) => {
    const refunds = ledger.transactions.filter((x) => x.refundOf === t.id);
    if (refunds.length) {
      const ok = await confirm({ title: 'Delete purchase and refunds?', body: `This purchase has ${refunds.length} linked refund${refunds.length > 1 ? 's' : ''}. They'll be deleted too.`, confirm: 'Delete all', danger: true });
      if (!ok) return;
    }
    await commit([del('transactions', t.id), ...refunds.map((r) => del('transactions', r.id))], { undoable: 'Transaction deleted' });
  };

  const onContext = (e: React.MouseEvent, t: Transaction) => {
    setMenuTx(t);
    menu.openAt(e);
  };

  const filtersActive = filter !== 'all' || account || category || q;
  const untrackedId = ledger.categories.find((c) => c.kind === 'expense' && c.name === 'Untracked')?.id;
  const untracked = untrackedId ? ledger.transactions.filter((t) => t.categoryId === untrackedId) : [];

  return (
    <div className="page">
      <PageHeader
        title="Transactions"
        sub={
          <>
            {list.length} {list.length === 1 ? 'entry' : 'entries'} · in <Money value={totals.income} /> · out <Money value={totals.expense} />
          </>
        }
        actions={
          <>
            {!mobile && <PeriodSwitch />}
            <Button variant="primary" icon="plus" onClick={() => openTxForm()}>
              {mobile ? 'Add' : 'New'}
            </Button>
          </>
        }
      />
      {untracked.length > 0 && category !== untrackedId && (
        <button type="button" className="check-nudge card mat-solid" onClick={() => { setCategory(untrackedId!); setScope('all'); setFilter('all'); }}>
          <Glyph icon="untracked" size="sm" />
          <span className="check-nudge-text">
            <strong>
              {untracked.length} forgotten {untracked.length === 1 ? 'expense' : 'expenses'} to sort out
            </strong>
            <small>Found by balance checks. Tap one and pick what it was — your reports get more accurate.</small>
          </span>
          <Icon name="chevronRight" size={16} className="muted" />
        </button>
      )}
      <div className="toolbar">
        <TextInput icon="search" placeholder="Search description, merchant, amount…" value={q} onChange={(e) => setQ(e.target.value)} className="toolbar-search" aria-label="Search transactions" />
        <Segmented
          size="sm"
          label="Type"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'income', label: 'In' },
            { value: 'expense', label: 'Out' },
            { value: 'transfer', label: 'Transfers' },
            { value: 'refund', label: 'Refunds' },
          ]}
        />
        <div className="toolbar-selects">
          <NativeSelect value={account} onChange={setAccount} options={[{ value: '', label: 'All accounts' }, ...ledger.accounts.map((a) => ({ value: a.id, label: a.name }))]} />
          <NativeSelect value={category} onChange={setCategory} options={[{ value: '', label: 'All categories' }, ...ledger.categories.map((c) => ({ value: c.id, label: c.name, group: c.kind === 'income' ? 'Income' : 'Expense' }))]} />
          <Segmented size="sm" label="Range" value={scope} onChange={setScope} options={[{ value: 'period', label: 'This period' }, { value: 'all', label: 'All time' }]} />
        </div>
      </div>

      {list.length === 0 ? (
        <Empty
          icon={filtersActive ? 'search' : 'list'}
          title={filtersActive ? 'No matching transactions' : 'Nothing recorded in this period'}
          body={filtersActive ? 'Try a different search or clear the filters.' : 'Add income, spending or a transfer and it will appear here.'}
          watermark={!filtersActive}
          action={
            filtersActive ? (
              <Button variant="secondary" onClick={() => { setFilter('all'); setAccount(''); setCategory(''); setQ(''); }}>
                Clear filters
              </Button>
            ) : (
              <Button variant="primary" icon="plus" onClick={() => openTxForm()}>
                Add transaction
              </Button>
            )
          }
        />
      ) : (
        <div className="tx-groups">
          {groups.map((g) => {
            if (shown >= limit) return null;
            const items = g.items.slice(0, limit - shown);
            shown += items.length;
            return (
              <section key={g.date} className="tx-group">
                <header className="tx-group-head">
                  <span>{fmtDate(g.date, 'long')}</span>
                  <Money value={g.net} plus className="tx-group-net" />
                </header>
                <div className="card mat-solid tx-list">
                  {items.map((t) => (
                    <TxRow key={t.id} t={t} ledger={ledger} onContext={onContext} />
                  ))}
                </div>
              </section>
            );
          })}
          {list.length > limit && (
            <Button variant="secondary" block onClick={() => setLimit((n) => n + 100)}>
              Show more ({list.length - limit} left)
            </Button>
          )}
        </div>
      )}
      <Menu
        anchor={menu.anchor}
        onClose={menu.close}
        items={
          menuTx
            ? [
                { label: 'Open', icon: 'file', onSelect: () => showTx(menuTx.id) },
                { label: 'Edit', icon: 'edit', onSelect: () => editTx(menuTx.id), hint: 'E' },
                ...(menuTx.type === 'expense' && refundableRemaining(menuTx, ledger.transactions) > 0
                  ? [{ label: 'Record refund', icon: 'refund', onSelect: () => openTxForm({ refundOf: menuTx.id }) }]
                  : []),
                { label: 'Duplicate', icon: 'plus', onSelect: () => openTxForm({ type: menuTx.type, accountId: menuTx.accountId, categoryId: menuTx.categoryId, amount: menuTx.amount }) },
                'sep',
                { label: 'Delete', icon: 'trash', danger: true, onSelect: () => remove(menuTx) },
              ]
            : []
        }
      />
    </div>
  );
}

/* ── Detail sheet ── */

export function TxDetailSheet() {
  const id = useUI((s) => s.txDetail);
  const ledger = useApp((s) => s.ledger);
  const t = id ? ledger.transactions.find((x) => x.id === id) : undefined;
  const [last, setLast] = useState<Transaction | undefined>(t);
  if (t && t !== last) setLast(t);
  const tx = t ?? last;
  const confirm = useConfirm();
  const close = () => setUI({ txDetail: null });
  if (!tx) return null;

  const acc = ledger.accounts.find((a) => a.id === tx.accountId);
  const to = ledger.accounts.find((a) => a.id === tx.toAccountId);
  const cat = ledger.categories.find((c) => c.id === tx.categoryId);
  const origin = tx.refundOf ? ledger.transactions.find((x) => x.id === tx.refundOf) : undefined;
  const refunds = ledger.transactions.filter((x) => x.refundOf === tx.id);
  const bill = tx.billId ? ledger.bills.find((b) => b.id === tx.billId) : undefined;
  const debt = tx.debtId ? ledger.debts.find((d) => d.id === tx.debtId) : undefined;
  const typeLabel = { income: 'Income', expense: 'Expense', transfer: 'Transfer', refund: 'Refund' }[tx.type];

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this transaction?',
      body: refunds.length ? `Its ${refunds.length} linked refund${refunds.length > 1 ? 's' : ''} will be deleted too. You can undo right after.` : 'You can undo right after.',
      confirm: 'Delete',
      danger: true,
    });
    if (!ok) return;
    close();
    await commit([del('transactions', tx.id), ...refunds.map((r) => del('transactions', r.id))], { undoable: 'Transaction deleted' });
  };

  return (
    <Sheet
      open={!!t}
      onClose={close}
      title="Transaction"
      footer={
        <>
          <Button variant="ghost" icon="trash" onClick={remove}>
            Delete
          </Button>
          {tx.type === 'expense' && refundableRemaining(tx, ledger.transactions) > 0 && (
            <Button variant="secondary" icon="refund" onClick={() => openTxForm({ refundOf: tx.id })}>
              Refund
            </Button>
          )}
          <Button variant="primary" icon="edit" onClick={() => editTx(tx.id)}>
            Edit
          </Button>
        </>
      }
    >
      <div className="txd">
        <div className="txd-hero">
          <Glyph icon={txIcon(tx, ledger)} size="lg" color={txColor(tx, ledger)} />
          <span className="txd-type">{typeLabel}</span>
          <TxAmount type={tx.type} amount={tx.amount} className="txd-amount" />
          <span className="txd-title">{txTitle(tx, ledger)}</span>
        </div>
        {cat && (cat.name === 'Untracked' || cat.name === 'Untracked income') && (
          <div className="txd-sort">
            <strong>{tx.type === 'expense' ? 'What did you spend this on?' : 'Where did this money come from?'}</strong>
            <small>Pick a category. A rough guess is better than nothing.</small>
            <div className="chips">
              {ledger.categories
                .filter((c) => c.kind === cat.kind && !c.archived && c.id !== cat.id && c.name !== 'Untracked' && c.name !== 'Untracked income')
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="chip"
                    style={{ '--g': categoryColor(c) } as React.CSSProperties}
                    onClick={async () => {
                      const desc = /^Untracked (spending|money in)$/.test(tx.description) ? '' : tx.description;
                      await commit([put('transactions', { ...tx, categoryId: c.id, description: desc, updatedAt: now() })], { undoable: `Saved as ${c.name}` });
                    }}
                  >
                    <Icon name={c.icon} size={14} />
                    {c.name}
                  </button>
                ))}
            </div>
          </div>
        )}
        <dl className="kv">
          <div>
            <dt>Date</dt>
            <dd>{fmtDate(tx.date, 'long')}</dd>
          </div>
          {tx.type === 'transfer' ? (
            <>
              <div>
                <dt>From</dt>
                <dd>{acc?.name ?? 'Deleted account'}</dd>
              </div>
              <div>
                <dt>To</dt>
                <dd>
                  {to?.name ?? 'Deleted account'}
                  {to?.type === 'credit' && <span className="kv-note">Card repayment</span>}
                </dd>
              </div>
            </>
          ) : (
            <div>
              <dt>Account</dt>
              <dd>
                {tx.accountId ? acc?.name : 'Not from an account'} <span className="kv-note">{acc ? ACCOUNT_TYPE_LABEL[acc.type] : ''}</span>
              </dd>
            </div>
          )}
          {cat && (
            <div>
              <dt>Category</dt>
              <dd>{cat.name}</dd>
            </div>
          )}
          {tx.merchant && (
            <div>
              <dt>Merchant</dt>
              <dd>{tx.merchant}</dd>
            </div>
          )}
          {bill && (
            <div>
              <dt>Bill</dt>
              <dd>{bill.name}</dd>
            </div>
          )}
          {debt && (
            <div>
              <dt>Debt payment</dt>
              <dd>{debt.name}</dd>
            </div>
          )}
          {origin && (
            <div>
              <dt>Refund of</dt>
              <dd>
                <button className="link" onClick={() => showTx(origin.id)}>
                  {txTitle(origin, ledger)} · {withCur(formatMoney(origin.amount))}
                </button>
              </dd>
            </div>
          )}
          {refunds.length > 0 && (
            <div>
              <dt>Refunded</dt>
              <dd>
                <Money value={refundedAmount(tx, ledger.transactions)} /> of <Money value={tx.amount} />
                <div className="kv-links">
                  {refunds.map((r) => (
                    <button key={r.id} className="link" onClick={() => showTx(r.id)}>
                      {fmtDate(r.date)} · {withCur(formatMoney(r.amount))}
                    </button>
                  ))}
                </div>
              </dd>
            </div>
          )}
          <div>
            <dt>Recorded</dt>
            <dd className="kv-muted">{new Date(tx.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</dd>
          </div>
        </dl>
        {tx.receipt && (
          <div className="txd-receipt">
            {tx.receipt.mime.startsWith('image/') ? (
              <img src={tx.receipt.dataUrl} alt={`Receipt: ${tx.receipt.name}`} />
            ) : (
              <a className="receipt-chip" href={tx.receipt.dataUrl} download={tx.receipt.name}>
                <Icon name="file" size={18} />
                <span>{tx.receipt.name}</span>
                <Icon name="download" size={16} />
              </a>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}

