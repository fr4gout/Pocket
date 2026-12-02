/**
 * Balance check — the fix for "I spent something and forgot to add it".
 *
 * Open your wallet, bank app and bKash/Nagad/Rocket, type what each really holds, and POCKET
 * records the difference: missing money becomes "Untracked" spending, extra money becomes
 * "Untracked income". Every account remembers when it was last checked.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ACCOUNT_TYPE_LABEL,
  GROUP_LABEL,
  GROUP_OF,
  GROUP_ORDER,
  adjustmentFor,
  balances,
  daysSince,
  reconcile,
  today,
  type Account,
  type Category,
  type ID,
  type Ledger,
  type Minor,
} from '../engine';
import { SYSTEM_CATEGORY } from '../data/seed';
import type { Op } from '../data/repo';
import { commit, now, put, uid, updateSettings, useApp } from '../data/store';
import { navigate } from '../lib/hooks';
import { ACCOUNT_ICON } from '../ui/icons';
import { ACCOUNT_COLOR } from '../ui/colors';
import { Sheet } from '../ui/overlay';
import { Badge, Button, Card, Empty, Field, Glyph, Money, MoneyInput, NativeSelect, PageHeader, Segmented, TextInput, cx, useHidden } from '../ui/primitives';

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

/* ── Screen: check every account at once ── */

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
  const [result, setResult] = useState<{ missing: Minor; extra: Minor; count: number } | null>(null);

  const rows = accounts.map((a) => {
    const expected = bal.get(a.id) ?? 0;
    const v = typed[a.id];
    const diff = v == null ? null : toBalance(a, v) - expected;
    return { a, expected, v, diff, age: checkAge(checkedAt, a, t0) };
  });
  const entered = rows.filter((r) => r.v != null);
  const missing = entered.reduce((s, r) => s + (r.diff! < 0 ? -r.diff! : 0), 0);
  const extra = entered.reduce((s, r) => s + (r.diff! > 0 ? r.diff! : 0), 0);

  const save = async () => {
    if (!entered.length) return;
    setSaving(true);
    try {
      let working = ledger;
      const ops: Op[] = [];
      for (const r of entered) {
        const res = checkOps(working, r.a, toBalance(r.a, r.v!), 'record', {});
        ops.push(...res.ops);
        // Later rows must see categories created by earlier rows.
        if (res.ops.some((o) => o.op === 'put' && o.kind === 'categories')) {
          working = { ...working, categories: [...working.categories, ...res.ops.filter((o) => o.op === 'put' && o.kind === 'categories').map((o) => (o as any).row)] };
        }
      }
      if (ops.length) await commit(ops, { undoable: `Balance check saved · ${entered.length} account${entered.length === 1 ? '' : 's'}` });
      const stamp = now();
      const next = { ...(checkedAt ?? {}) };
      for (const r of entered) next[r.a.id] = stamp;
      await updateSettings({ checkedAt: next });
      setResult({ missing, extra, count: entered.length });
      setTyped({});
      window.scrollTo?.({ top: 0 });
      document.querySelector('.content')?.scrollTo({ top: 0, behavior: 'smooth' });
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

  let lastGroup = '';
  return (
    <div className="page narrow check-page">
      <PageHeader back={() => navigate('/accounts')} title="Balance check" sub="Open your wallet, bank and bKash/Nagad apps and type what each really has. Any difference is recorded so nothing you forgot goes missing." />
      {result && (
        <Card className="check-result" pad>
          <Glyph icon="check" size="md" />
          <div className="check-result-text">
            <strong>
              {result.missing === 0 && result.extra === 0 ? 'All balances match. Great tracking!' : `Checked ${result.count} account${result.count === 1 ? '' : 's'} — balances now match`}
            </strong>
            {result.missing > 0 && (
              <span>
                <Money value={result.missing} /> you'd forgotten is now in your spending as “Untracked”.
              </span>
            )}
            {result.extra > 0 && (
              <span>
                <Money value={result.extra} /> extra was added as income.
              </span>
            )}
          </div>
          <div className="check-result-actions">
            {result.missing > 0 && (
              <Button variant="primary" size="sm" onClick={() => navigate('/transactions')}>
                Sort what it was
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setResult(null)}>
              Done
            </Button>
          </div>
        </Card>
      )}
      {!(result && !entered.length) && (
      <Card className="check-summary" pad>
        <div className="check-summary-row">
          <div>
            <span className="check-k">Forgot to record</span>
            <Money value={missing} className={cx('check-v', missing > 0 && 'is-neg')} decimals="never" />
          </div>
          <div>
            <span className="check-k">Extra found</span>
            <Money value={extra} className={cx('check-v', extra > 0 && 'is-pos')} decimals="never" />
          </div>
          <div>
            <span className="check-k">Entered</span>
            <span className="check-v num">
              {entered.length}/{rows.length}
            </span>
          </div>
        </div>
        <p className="form-note">
          <span>Missing money is saved as “Untracked” spending, so your spending totals stay honest. Tap it later in Transactions to change the category.</span>
        </p>
      </Card>
      )}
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
        {rows.map(({ a, expected, v, diff, age }) => {
          const group = GROUP_OF[a.type];
          const head = group !== lastGroup ? GROUP_LABEL[group] : null;
          lastGroup = group;
          return (
            <div key={a.id} className="check-block">
              {head && <h2 className="group-label">{head}</h2>}
              <div className={cx('card mat-solid check-row', diff === 0 && 'is-ok', diff != null && diff !== 0 && 'is-off')}>
                <Glyph icon={ACCOUNT_ICON[a.type]} size="sm" color={ACCOUNT_COLOR[a.type]} />
                <div className="check-name">
                  <strong>{a.name}</strong>
                  <small>
                    {a.type === 'credit' ? 'Owed in app ' : 'In app '}
                    <Money value={toDisplay(a, expected)} /> · {checkLabel(age)}
                  </small>
                  {diff != null && (
                    <span className={cx('check-diff', diff < 0 ? 'is-neg' : diff > 0 ? 'is-pos' : 'is-ok')}>
                      {diff === 0 ? 'Matches ✓' : diff < 0 ? <>Untracked spending <Money value={-diff} /></> : <>Untracked money in <Money value={diff} /></>}
                    </span>
                  )}
                </div>
                <div className="check-input">
                  <MoneyInput value={v ?? null} onChange={(x) => { setResult(null); setTyped((t) => ({ ...t, [a.id]: x })); }} placeholder={hidden ? '••••' : a.type === 'credit' ? 'Owed now' : 'Real balance'} allowNegative={a.type !== 'credit'} />
                  <button type="button" className={cx('chip check-same', diff === 0 && 'is-active')} onClick={() => setTyped((t) => ({ ...t, [a.id]: toDisplay(a, expected) }))}>
                    Same
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="check-actions">
        <Button variant="ghost" onClick={() => setTyped({})} disabled={!entered.length}>
          Clear
        </Button>
        <Button variant="primary" icon="check" onClick={save} disabled={!entered.length || saving}>
          {entered.length ? `Save check (${entered.length})` : 'Enter a balance to save'}
        </Button>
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
