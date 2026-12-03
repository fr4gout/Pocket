/**
 * Balance check — the fix for "I spent something and forgot to add it".
 *
 * The full screen reconciles every account against ONE total gap: spending you remember shrinks
 * it, the rest goes to Extra, and money that is only on the wrong account is moved, not counted.
 * The single-account sheet records one account's difference as "Untracked" or fixes its start
 * balance. Every account remembers when it was last checked.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ACCOUNT_TYPE_LABEL,
  GROUP_LABEL,
  GROUP_OF,
  GROUP_ORDER,
  adjustmentFor,
  afterCashOut,
  balances,
  daysSince,
  gapSummary,
  reconcile,
  settleGap,
  today,
  type Account,
  type Category,
  type GapLeftover,
  type ID,
  type Ledger,
  type Minor,
} from '../engine';
import { SYSTEM_CATEGORY } from '../data/seed';
import type { Op } from '../data/repo';
import { commit, getState, now, put, uid, updateSettings, useApp } from '../data/store';
import { openTxForm, showTx } from '../data/ui';
import { navigate } from '../lib/hooks';
import { ACCOUNT_ICON } from '../ui/icons';
import { ACCOUNT_COLOR } from '../ui/colors';
import { Sheet, NativeSelect } from '../ui/overlay';
import { Badge, Button, Card, Empty, Field, Glyph, Money, MoneyInput, PageHeader, Segmented, TextInput, cx, useHidden } from '../ui/primitives';

/** Days after which an account counts as "needs a check". */
export const CHECK_EVERY = 7;

/** Find a built-in category, or create it (returned as an op) for vaults made before it existed. */
export function systemCategory(ledger: Ledger, key: keyof typeof SYSTEM_CATEGORY): { id: ID; ops: Op[] } {
  const def = SYSTEM_CATEGORY[key];
  const found = ledger.categories.find((c) => c.kind === def.kind && c.name.toLowerCase() === def.name.toLowerCase());
  if (found) return { id: found.id, ops: found.archived ? [put('categories', { ...found, archived: false })] : [] };
  const row: Category = { id: uid(), name: def.name, kind: def.kind, icon: def.icon, archived: false };
  return { id: row.id, ops: [put('categories', row)] };
}

/** For cards the user types what they owe; everything else is the balance. */
const toBalance = (a: Account, typed: Minor) => (a.type === 'credit' ? -typed : typed);
const toDisplay = (a: Account, balance: Minor) => (a.type === 'credit' ? -balance : balance);

export function checkAge(checkedAt: Record<string, string> | undefined, a: Account, t0: string) {
  return daysSince(checkedAt?.[a.id], t0);
}

export function checkLabel(days: number | null) {
  if (days == null) return 'Never checked';
  if (days === 0) return 'Checked today';
  if (days === 1) return 'Checked yesterday';
  return `Checked ${days} days ago`;
}

/** Accounts that are due a check (never checked, or not in the last week). */
export function dueForCheck(ledger: Ledger, checkedAt: Record<string, string> | undefined, t0: string) {
  return ledger.accounts.filter((a) => {
    if (a.archived) return false;
    const d = checkAge(checkedAt, a, t0);
    return d == null || d >= CHECK_EVERY;
  });
}

/** Builds the ops for one account's check. Returns null when nothing needs recording. */
function checkOps(ledger: Ledger, a: Account, actual: Minor, mode: 'record' | 'opening', opts: { categoryId?: ID; note?: string }) {
  const t0 = today();
  const r = reconcile(ledger, a.id, actual, t0);
  if (r.difference === 0) return { ops: [] as Op[], difference: 0 };
  if (mode === 'opening') {
    return { ops: [put('accounts', { ...a, openingBalance: a.openingBalance + r.difference })], difference: r.difference };
  }
  const ops: Op[] = [];
  const out = r.difference < 0 && opts.categoryId ? { id: opts.categoryId, ops: [] } : systemCategory(ledger, 'untracked');
  const inn = systemCategory(ledger, 'untrackedIn');
  if (r.difference < 0) ops.push(...out.ops);
  else ops.push(...inn.ops);
  const stamp = now();
  const tx = adjustmentFor(r, { id: uid(), date: t0, stamp, expenseCategoryId: out.id, incomeCategoryId: inn.id, note: opts.note });
  if (tx) ops.push(put('transactions', tx));
  return { ops, difference: r.difference };
}

/* ── Screen: reconcile every account at once ──
   Works like totalling the balance column of a budget sheet: type what each account really holds,
   see ONE total gap, add the spending you remember while it shrinks, then put the rest in Extra. */

export function BalanceCheck() {
  const ledger = useApp((s) => s.ledger);
  const checkedAt = useApp((s) => s.settings.checkedAt);
  const hidden = useHidden();
  const t0 = today();
  const bal = useMemo(() => balances(ledger, t0), [ledger, t0]);
  const accounts = useMemo(
    () =>
      ledger.accounts
        .filter((a) => !a.archived)
        .sort((a, b) => GROUP_ORDER.indexOf(GROUP_OF[a.type]) - GROUP_ORDER.indexOf(GROUP_OF[b.type]) || a.sort - b.sort),
    [ledger.accounts],
  );
  const [typed, setTyped] = useState<Record<ID, Minor | null>>({});
  const [saving, setSaving] = useState(false);
  const [since, setSince] = useState(now);
  const [result, setResult] = useState<{ gap: Minor; misplaced: Minor; leftover: GapLeftover; count: number } | null>(null);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const actuals = useMemo(() => {
    const m = new Map<ID, Minor>();
    for (const [id, v] of Object.entries(typed)) {
      const a = byId.get(id);
      if (a && v != null) m.set(id, toBalance(a, v));
    }
    return m;
  }, [typed, byId]);
  const g = useMemo(() => gapSummary(ledger, actuals, t0), [ledger, actuals, t0]);
  const counted = actuals.size;
  const cashWorth = [...actuals].reduce((s, [id, v]) => s + afterCashOut(byId.get(id)!.type, v), 0);
  // What you added while this check is open (the gap shrinks with each one).
  const added = useMemo(
    () => ledger.transactions.filter((t) => t.createdAt >= since && t.type !== 'transfer' && !t.description.startsWith('Balance check')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [ledger.transactions, since],
  );
  const catName = (id?: ID) => ledger.categories.find((c) => c.id === id)?.name;
  // Pre-pick the account that is most off, so "add" lands where the money went.
  const worst = (sign: 1 | -1) => [...g.rows].sort((a, b) => sign * (b.difference - a.difference))[0]?.accountId;

  const settle = async (leftover: GapLeftover) => {
    if (!counted || saving) return;
    setSaving(true);
    try {
      const live = getState().ledger;
      const fresh = gapSummary(live, actuals, today());
      const extra = systemCategory(live, 'extra');
      const inn = systemCategory(live, 'untrackedIn');
      const txs = settleGap(fresh.rows, { date: today(), stamp: now(), uid, extraCategoryId: extra.id, incomeCategoryId: inn.id, leftover });
      const needs = (pred: (t: (typeof txs)[number]) => boolean) => txs.some(pred);
      const ops: Op[] = [
        ...(needs((t) => t.categoryId === extra.id) ? extra.ops : []),
        ...(needs((t) => t.categoryId === inn.id) ? inn.ops : []),
        ...txs.map((t) => put('transactions', t)),
      ];
      if (ops.length) await commit(ops, { undoable: 'Balance check saved' });
      const stamp = now();
      const next = { ...(checkedAt ?? {}) };
      for (const id of actuals.keys()) next[id] = stamp;
      await updateSettings({ checkedAt: next });
      setResult({ gap: fresh.gap, misplaced: fresh.misplaced, leftover, count: counted });
      setTyped({});
      setSince(now());
      document.querySelector('.content')?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  if (!accounts.length) {
    return (
      <div className="page narrow">
        <PageHeader back={() => navigate('/accounts')} title="Balance check" />
        <Empty icon="scale" title="No accounts to check" body="Add cash, bank or mobile banking accounts first." action={<Button variant="primary" icon="plus" onClick={() => navigate('/accounts/new')}>Add account</Button>} />
      </div>
    );
  }

  const gapTone = g.gap < 0 ? 'is-neg' : g.gap > 0 ? 'is-pos' : counted ? 'is-ok' : '';
  let lastGroup = '';
  return (
    <div className="page narrow check-page">
      <PageHeader back={() => navigate('/accounts')} title="Balance check" sub="Type what each account really holds. Add the spending you remember while the gap shrinks, then put whatever is left in Extra." />

      {result && (
        <Card className="check-result" pad>
          <Glyph icon="check" size="md" />
          <div className="check-result-text">
            <strong>{result.gap === 0 && result.misplaced === 0 ? 'All balances match. Great tracking!' : `Checked ${result.count} account${result.count === 1 ? '' : 's'} — balances now match`}</strong>
            {result.gap < 0 && (
              <span>
                <Money value={-result.gap} /> unexplained spending was added to Extra.
              </span>
            )}
            {result.gap > 0 && (
              <span>
                <Money value={result.gap} /> {result.leftover === 'extra' ? 'was taken off Extra.' : 'was recorded as money in.'}
              </span>
            )}
            {result.misplaced > 0 && (
              <span>
                <Money value={result.misplaced} /> was on the wrong account and has been moved — not counted as spending.
              </span>
            )}
          </div>
          <div className="check-result-actions">
            <Button variant="ghost" size="sm" onClick={() => setResult(null)}>
              Done
            </Button>
          </div>
        </Card>
      )}

      {/* The one number that matters: the total gap */}
      <Card className={cx('gap-card', gapTone)} pad>
        <div className="gap-top">
          <div className="gap-cell">
            <span className="check-k">In POCKET</span>
            <Money value={g.expected} className="gap-sub-v" decimals="never" />
          </div>
          <span className="gap-op" aria-hidden>
            vs
          </span>
          <div className="gap-cell">
            <span className="check-k">Really have</span>
            <Money value={g.actual} className="gap-sub-v" decimals="never" />
          </div>
        </div>
        <div className="gap-main">
          <span className="check-k">{g.gap < 0 ? 'Spent but not recorded' : g.gap > 0 ? 'More than recorded' : 'Gap'}</span>
          <Money value={Math.abs(g.gap)} className={cx('gap-v', gapTone)} />
        </div>
        <p className="gap-hint">
          {!counted
            ? 'Type a real balance below to start. Accounts you skip are left out.'
            : g.gap < 0
              ? 'Retrace your steps and add what you remember. Whatever is left goes to Extra.'
              : g.gap > 0
                ? 'Add money you forgot to record, or take the rest off Extra.'
                : g.misplaced > 0
                  ? 'Totals match — some money is just on the wrong account. Saving moves it, nothing counts as spending.'
                  : 'Everything matches ✓'}
        </p>
        {counted > 0 && cashWorth !== g.actual && (
          <p className="gap-cash">
            Worth in cash after bKash/Nagad/Rocket cash-out charge: <Money value={cashWorth} decimals="never" />
          </p>
        )}
        {counted > 0 && g.gap !== 0 && (
          <div className="gap-actions">
            {g.gap < 0 ? (
              <Button variant="secondary" icon="plus" block onClick={() => openTxForm({ type: 'expense', accountId: worst(-1) })}>
                Add spending I remember
              </Button>
            ) : (
              <Button variant="secondary" icon="plus" block onClick={() => openTxForm({ type: 'income', accountId: worst(1) })}>
                Add money I got
              </Button>
            )}
          </div>
        )}
        {added.length > 0 && (
          <div className="gap-added">
            <span className="check-k">Added during this check</span>
            {added.map((t) => (
              <button key={t.id} type="button" className="gap-added-row" onClick={() => showTx(t.id)}>
                <span>{t.description || catName(t.categoryId) || 'Transaction'}</span>
                <Money value={t.type === 'expense' ? -t.amount : t.amount} plus className={t.type === 'expense' ? 'is-neg' : 'is-pos'} />
              </button>
            ))}
          </div>
        )}
      </Card>

      <div
        className="check-list stagger"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
          e.preventDefault();
          const inputs = [...e.currentTarget.querySelectorAll<HTMLInputElement>('.check-input input')];
          const next = inputs[inputs.indexOf(e.target) + 1];
          if (next) next.focus();
          else e.target.blur();
        }}
      >
        {accounts.map((a) => {
          const expected = bal.get(a.id) ?? 0;
          const v = typed[a.id];
          const diff = v == null ? null : toBalance(a, v) - expected;
          const group = GROUP_OF[a.type];
          const head = group !== lastGroup ? GROUP_LABEL[group] : null;
          lastGroup = group;
          return (
            <div key={a.id} className="check-block">
              {head && <h2 className="group-label">{head}</h2>}
              <div className={cx('card mat-solid check-row', diff === 0 && 'is-ok', diff != null && diff < 0 && 'is-off', diff != null && diff > 0 && 'is-over')}>
                <Glyph icon={ACCOUNT_ICON[a.type]} size="sm" color={ACCOUNT_COLOR[a.type]} />
                <div className="check-name">
                  <strong>{a.name}</strong>
                  <small>
                    {a.type === 'credit' ? 'Owed in app ' : 'In app '}
                    <Money value={toDisplay(a, expected)} /> · {checkLabel(checkAge(checkedAt, a, t0))}
                  </small>
                  {diff != null && (
                    <span className={cx('check-diff', diff < 0 ? 'is-neg' : diff > 0 ? 'is-pos' : 'is-ok')}>
                      {diff === 0 ? 'Matches ✓' : diff < 0 ? <>Short by <Money value={-diff} /></> : <>Over by <Money value={diff} /></>}
                    </span>
                  )}
                </div>
                <div className="check-input">
                  <MoneyInput value={v ?? null} onChange={(x) => { setResult(null); setTyped((t) => ({ ...t, [a.id]: x })); }} placeholder={hidden ? '••••' : a.type === 'credit' ? 'Owed now' : 'Real balance'} allowNegative={a.type !== 'credit'} />
                  <button type="button" className={cx('chip check-same', diff === 0 && 'is-active')} onClick={() => { setResult(null); setTyped((t) => ({ ...t, [a.id]: toDisplay(a, expected) })); }}>
                    Same
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="check-actions">
        <div className="check-bar">
        <Button variant="ghost" onClick={() => setTyped({})} disabled={!counted || saving}>
          Clear
        </Button>
        {g.gap > 0 && (
          <Button variant="secondary" onClick={() => settle('income')} disabled={saving}>
            As income
          </Button>
        )}
        <Button variant="primary" icon="check" className="check-go" onClick={() => settle('extra')} loading={saving} disabled={!counted}>
          {!counted ? (
            'Type a balance to start'
          ) : g.gap < 0 ? (
            <>Put <Money value={-g.gap} decimals="never" /> in Extra</>
          ) : g.gap > 0 ? (
            <>Take <Money value={g.gap} decimals="never" /> off Extra</>
          ) : g.misplaced > 0 ? (
            'Fix accounts'
          ) : (
            'Mark as checked'
          )}
        </Button>
        </div>
      </div>
    </div>
  );
}

/* ── Sheet: update one account's balance ── */

export function UpdateBalanceSheet({ open, account, onClose }: { open: boolean; account?: Account; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const checkedAt = useApp((s) => s.settings.checkedAt);
  const [value, setValue] = useState<Minor | null>(null);
  const [mode, setMode] = useState<'record' | 'opening'>('record');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;
    setValue(null);
    setMode('record');
    setCategoryId('');
    setNote('');
  }, [open, account?.id]);

  if (!account) return null;
  const t0 = today();
  const expected = balances(ledger, t0).get(account.id) ?? 0;
  const diff = value == null ? null : toBalance(account, value) - expected;
  const cats = ledger.categories.filter((c) => !c.archived && c.kind === 'expense');

  const save = async () => {
    if (value == null) return;
    const res = checkOps(ledger, account, toBalance(account, value), mode, { categoryId: diff! < 0 && categoryId ? categoryId : undefined, note });
    if (res.ops.length) await commit(res.ops, { undoable: mode === 'opening' ? 'Opening balance corrected' : 'Balance updated' });
    await updateSettings({ checkedAt: { ...(checkedAt ?? {}), [account.id]: now() } });
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Update ${account.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={value == null}>
            {diff === 0 ? 'Mark as checked' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <div className="check-sheet-top">
          <span className="check-k">{account.type === 'credit' ? 'Owed according to POCKET' : 'Balance in POCKET'}</span>
          <Money value={toDisplay(account, expected)} className="check-v" />
          <small className="muted">{ACCOUNT_TYPE_LABEL[account.type]} · {checkLabel(checkAge(checkedAt, account, t0))}</small>
        </div>
        <Field label={account.type === 'credit' ? 'What you really owe now' : 'What it really has now'} hint="Check your wallet, bank app or the *247# / app balance">
          <MoneyInput value={value} onChange={setValue} large autoFocus allowNegative={account.type !== 'credit'} />
        </Field>
        {diff != null && diff !== 0 && (
          <>
            <div className={cx('check-callout', diff < 0 ? 'is-neg' : 'is-pos')}>
              {diff < 0 ? (
                <>
                  <Money value={-diff} /> left this account without being recorded.
                </>
              ) : (
                <>
                  <Money value={diff} /> more than recorded is in this account.
                </>
              )}
            </div>
            <Segmented
              label="How to record the difference"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'record', label: diff < 0 ? 'I spent it' : 'Money came in' },
                { value: 'opening', label: 'Fix start balance' },
              ]}
            />
            {mode === 'record' ? (
              <>
                {diff < 0 && (
                  <Field label="Category" optional hint="Leave empty to file it under Untracked">
                    <NativeSelect value={categoryId} onChange={setCategoryId} options={[{ value: '', label: 'Untracked (decide later)' }, ...cats.filter((c) => c.name !== 'Untracked').map((c) => ({ value: c.id, label: c.name }))]} />
                  </Field>
                )}
                <Field label="Note" optional>
                  <TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder={diff < 0 ? 'e.g. rickshaw, tea, small shopping' : 'e.g. cash gift'} maxLength={80} />
                </Field>
              </>
            ) : (
              <p className="form-note">The opening balance changes by the difference. Nothing is counted as spending or income — use this when the starting balance was entered wrong.</p>
            )}
          </>
        )}
        {diff === 0 && <div className="check-callout is-ok">Everything matches. Nice tracking.</div>}
      </div>
    </Sheet>
  );
}

/** Compact nudge for Overview / Accounts. */
export function CheckNudge({ compact }: { compact?: boolean }) {
  const ledger = useApp((s) => s.ledger);
  const checkedAt = useApp((s) => s.settings.checkedAt);
  const snoozed = useApp((s) => s.settings.checkSnoozedUntil);
  const t0 = today();
  const due = dueForCheck(ledger, checkedAt, t0);
  if (!due.length || (snoozed && snoozed >= t0)) return null;
  return (
    <div className={cx('check-nudge card mat-solid', compact && 'is-compact')} role="button" tabIndex={0} onClick={() => navigate('/check')} onKeyDown={(e) => e.key === 'Enter' && navigate('/check')}>
      <Glyph icon="scale" size="sm" />
      <span className="check-nudge-text">
        <strong>Time for a balance check</strong>
        <small>
          {due.length === 1 ? `${due[0].name} hasn't` : `${due.length} accounts haven't`} been checked in a week. Catch spending you forgot to add.
        </small>
      </span>
      <span className="check-nudge-actions">
        <Button
          variant="ghost"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            // Hide the reminder until tomorrow.
            void updateSettings({ checkSnoozedUntil: t0 });
          }}
        >
          Later
        </Button>
        <Badge tone="strong">Check</Badge>
      </span>
    </div>
  );
}
