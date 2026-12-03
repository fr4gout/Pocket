import { useEffect, useRef, useState } from 'react';
import { ACCOUNT_TYPE_LABEL, GROUP_LABEL, GROUP_OF, formatMoney, parseMoney, type AccountType, type Minor } from '../engine';
import { defaultSettings } from '../data/repo';
import { sampleLedger, starterLedger } from '../data/seed';
import { createVault, now, uid, unlock, unlockBiometric, useApp } from '../data/store';
import { Symbol } from '../ui/brand';
import { BANKISH, BankList } from '../data/banks';
import { ACCOUNT_ICON, Icon } from '../ui/icons';
import { ACCOUNT_COLOR } from '../ui/colors';
import { Button, Field, Glyph, MoneyInput, TextInput, cx, withCur } from '../ui/primitives';

interface Draft {
  key: string;
  type: AccountType;
  name: string;
  balance: Minor | null;
}

/** Quick-add buttons, in the order most people in Bangladesh hold money. */
const QUICK: { type: AccountType; name: string }[] = [
  { type: 'cash', name: 'Cash' },
  { type: 'bkash', name: 'bKash' },
  { type: 'nagad', name: 'Nagad' },
  { type: 'rocket', name: 'Rocket' },
  { type: 'bank', name: 'Bank' },
  { type: 'savings', name: 'Savings' },
  { type: 'credit', name: 'Credit card' },
];

let draftKey = 0;
const newDraft = (type: AccountType, existing: Draft[]): Draft => {
  if (BANKISH.has(type)) return { key: `d${++draftKey}`, type, name: '', balance: null };
  const base = QUICK.find((q) => q.type === type)?.name ?? ACCOUNT_TYPE_LABEL[type];
  const taken = new Set(existing.map((d) => d.name.trim().toLowerCase()));
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
  return { key: `d${++draftKey}`, type, name, balance: null };
};

type Step = 'welcome' | 'name' | 'account' | 'protect' | 'done';

/** On touch screens don't pop the keyboard automatically — it would cover the step's buttons. */
const finePointer = () =>
  typeof window !== 'undefined' && navigator.maxTouchPoints === 0 && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export function Onboarding() {
  const [step, setStepRaw] = useState<Step>('welcome');
  const [back, setBack] = useState(false);
  const [name, setName] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>(() => [newDraft('cash', [])]);
  const [accErr, setAccErr] = useState('');
  const [focusKey, setFocusKey] = useState('');
  const addDraft = (type: AccountType) => {
    const n = newDraft(type, drafts);
    // Banks need a name: jump straight into the name field.
    if (BANKISH.has(type)) setFocusKey(n.key);
    setDrafts([...drafts, n]);
  };
  const patchDraft = (key: string, patch: Partial<Draft>) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const removeDraft = (key: string) => setDrafts((d) => d.filter((x) => x.key !== key));
  const draftTotal = drafts.reduce((sum, d) => sum + (d.type === 'credit' ? -(d.balance ?? 0) : d.balance ?? 0), 0);
  const checkAccounts = () => {
    if (sample) return true;
    const names = drafts.map((d) => d.name.trim().toLowerCase()).filter(Boolean);
    const dup = names.find((n, i) => names.indexOf(n) !== i);
    if (dup) {
      setAccErr(`Two accounts are named "${dup}". Give each a different name, e.g. "DBBL" and "City Bank".`);
      return false;
    }
    setAccErr('');
    return true;
  };
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState(false);

  const steps: Step[] = ['welcome', 'name', 'account', 'protect'];
  const idx = steps.indexOf(step);
  const setStep = (next: Step) => {
    setBack(steps.indexOf(next) < idx);
    setStepRaw(next);
  };

  const finish = async (withPin: boolean) => {
    if (withPin) {
      if (!/^\d{6}$/.test(pin)) return setErr('Use exactly 6 digits');
      if (pin !== pin2) return setErr("PINs don't match");
    }
    setErr('');
    setBusy(true);
    try {
      const ledger = sample ? sampleLedger() : starterLedger();
      const checkedAt: Record<string, string> = {};
      if (!sample) {
        const used = new Set<string>();
        const nameOf = (d: Draft) => {
          let n = d.name.trim() || ACCOUNT_TYPE_LABEL[d.type];
          const base = n;
          for (let k = 2; used.has(n.toLowerCase()); k++) n = `${base} ${k}`;
          used.add(n.toLowerCase());
          return n;
        };
        drafts.forEach((d, i) => {
          const id = uid();
          // Balances typed today count as checked today.
          checkedAt[id] = now();
          ledger.accounts.push({
            id,
            name: nameOf(d).slice(0, 40),
            type: d.type,
            openingBalance: d.type === 'credit' ? -(d.balance ?? 0) : d.balance ?? 0,
            archived: false,
            createdAt: now(),
            sort: i,
            ...(d.type === 'credit' ? { creditLimit: 0 } : {}),
          });
        });
      }
      await createVault(withPin ? pin : null, {
        version: 1,
        ledger,
        settings: { ...defaultSettings, name: name.trim(), onboarded: true, lockEnabled: withPin, checkedAt },
      });
    } catch (e) {
      setErr(String((e as Error).message ?? e));
      setBusy(false);
    }
  };

  return (
    <div className="onb tex-grain">
      <div className="onb-wm" aria-hidden>
        POCKET
      </div>
      <div className={cx('onb-panel mat-elevated', back && 'is-back')} key={step}>
        {idx > 0 && (
          <div className="onb-progress" aria-hidden>
            {steps.slice(1).map((s, i) => (
              <span key={s} className={cx(i < idx && 'is-done')} />
            ))}
          </div>
        )}
        {step === 'welcome' && (
          <div className="onb-step">
            <Symbol size={56} />
            <h1 className="onb-title">POCKET</h1>
            <p className="onb-lead">Personal finance, kept private. Track cash, banks, bKash, Nagad, Rocket and cards. Plan each month and know what's left to spend.</p>
            <ul className="onb-points">
              <li><Icon name="shield" size={16} /> Encrypted on this device. No account, no cloud.</li>
              <li><Icon name="plan" size={16} /> Monthly plan: budget vs actual for income, bills, savings, debt</li>
              <li><Icon name="swap" size={16} /> Transfers and card payments are never counted twice</li>
            </ul>
            <Button variant="primary" size="lg" block onClick={() => setStep('name')} iconRight="chevronRight">
              Get started
            </Button>
          </div>
        )}
        {step === 'name' && (
          <form className="onb-step" onSubmit={(e) => { e.preventDefault(); setStep('account'); }}>
            <h1 className="onb-h">What should we call you?</h1>
            <p className="onb-sub">Only used for greetings. You can skip this.</p>
            <Field label="Name" optional>
              <TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus={finePointer()} maxLength={40} placeholder="e.g. Nabil" />
            </Field>
            <div className="onb-actions">
              <Button type="button" variant="ghost" onClick={() => setStep('welcome')}>
                Back
              </Button>
              <Button type="submit" variant="primary">
                Continue
              </Button>
            </div>
          </form>
        )}
        {step === 'account' && (
          <form className="onb-step" onSubmit={(e) => { e.preventDefault(); if (checkAccounts()) setStep('protect'); }}>
            <h1 className="onb-h">Where is your money?</h1>
            <p className="onb-sub">Add every place you keep money — cash, each bank, bKash, Nagad, Rocket. Type what each has today.</p>
            {!sample && (
              <>
                <div className="onb-accs">
                  {drafts.map((d) => (
                    <div key={d.key} className="onb-acc">
                      <Glyph icon={ACCOUNT_ICON[d.type]} size="sm" color={ACCOUNT_COLOR[d.type]} />
                      <div className="onb-acc-fields">
                        <input
                          className="onb-acc-name"
                          aria-label={`${ACCOUNT_TYPE_LABEL[d.type]} account name`}
                          value={d.name}
                          maxLength={40}
                          list={BANKISH.has(d.type) ? 'bd-banks' : undefined}
                          autoFocus={d.key === focusKey}
                          placeholder={d.type === 'bank' ? 'Bank name, e.g. DBBL' : d.type === 'savings' ? 'e.g. BRAC Bank DPS' : d.type === 'credit' ? 'Card, e.g. City Bank Amex' : ACCOUNT_TYPE_LABEL[d.type]}
                          onChange={(e) => patchDraft(d.key, { name: e.target.value })}
                        />
                        <small>{d.type === 'credit' ? 'Credit card · amount owed' : d.type === 'bank' ? 'Bank · tap to type or pick a bank' : GROUP_LABEL[GROUP_OF[d.type]]}</small>
                      </div>
                      <div className="onb-acc-bal">
                        <MoneyInput value={d.balance} onChange={(v) => patchDraft(d.key, { balance: v })} placeholder={d.type === 'credit' ? 'Owed' : '0'} />
                      </div>
                      <button type="button" className="icon-btn icon-btn-sm" aria-label={`Remove ${d.name || ACCOUNT_TYPE_LABEL[d.type]}`} onClick={() => removeDraft(d.key)}>
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                  ))}
                  {drafts.length === 0 && <p className="onb-empty">No accounts yet — tap one below. You can also add them later.</p>}
                </div>
                <BankList />
                <div className="onb-quick" role="group" aria-label="Add an account">
                  {QUICK.map((q) => (
                    <button key={q.type} type="button" className="chip" onClick={() => addDraft(q.type)}>
                      <Icon name="plus" size={13} />
                      {q.name}
                    </button>
                  ))}
                </div>
                <p className="onb-hint">
                  <Icon name="scale" size={14} />
                  <span>Not sure of the exact amount? Put your best guess. Later, a quick Balance check fixes it and catches anything you forgot to record.</span>
                </p>
                <div className="onb-total">
                  <span>
                    {drafts.length} account{drafts.length === 1 ? '' : 's'}
                  </span>
                  <strong className="num">{withCur(formatMoney(draftTotal))}</strong>
                </div>
                {accErr && <p className="field-error">{accErr}</p>}
              </>
            )}
            <label className="onb-sample">
              <input type="checkbox" className="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} />
              <span>
                <strong>Explore with sample data instead</strong>
                <small>Three months of example accounts, bills, budgets and goals. You can erase it any time.</small>
              </span>
            </label>
            <div className="onb-actions">
              <Button type="button" variant="ghost" onClick={() => setStep('name')}>
                Back
              </Button>
              <Button type="submit" variant="primary">
                Continue
              </Button>
            </div>
          </form>
        )}
        {step === 'protect' && (
          <form className="onb-step" onSubmit={(e) => { e.preventDefault(); finish(true); }}>
            <h1 className="onb-h">Protect your data</h1>
            <p className="onb-sub">Your data is always encrypted. With a PIN, the key is derived from it, so nobody can open POCKET on this device without it.</p>
            <div className="form-row">
              <Field label="PIN" hint="6 digits">
                <TextInput type="password" inputMode="numeric" autoComplete="new-password" value={pin} maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus={finePointer()} />
              </Field>
              <Field label="Repeat PIN" error={err}>
                <TextInput type="password" inputMode="numeric" autoComplete="new-password" value={pin2} maxLength={6} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 6))} invalid={!!err} />
              </Field>
            </div>
            <p className="onb-warn">
              <Icon name="lock" size={14} /> A forgotten PIN can't be recovered. Keep an encrypted backup.
            </p>
            <div className="onb-actions">
              <Button type="button" variant="ghost" onClick={() => finish(false)} disabled={busy}>
                Skip for now
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                Set PIN & finish
              </Button>
            </div>
          </form>
        )}
      </div>
      <p className="onb-foot">Works offline · Windows & Android</p>
    </div>
  );
}

/* ── Lock screen ── */

/** `opening`: a non-interactive copy rendered by the unlock reveal, PIN complete. */
export function LockScreen({ opening }: { opening?: boolean } = {}) {
  const vault = useApp((s) => s.vault);
  // Read from the key file, so it is known before the encrypted settings can load.
  const bio = !!(vault?.biometricAvailable && vault.biometricEnabled);
  // 6 = unlock on the 6th digit; null = an older 4–8 digit PIN, confirmed with the Unlock button.
  const digits = vault?.pinDigits ?? null;
  const max = digits ?? 8;
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [waitUntil, setWaitUntil] = useState(0);
  const [, force] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const waiting = waitUntil > Date.now();

  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => force((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [waiting]);

  const tryBio = async () => {
    if (!bio || busy) return;
    setErr('');
    if (!(await unlockBiometric())) setErr('Use your PIN, or tap the fingerprint to try again');
  };
  useEffect(() => {
    if (!opening) void tryBio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bio]);

  const submit = async (value = pin) => {
    if (waiting || busy || value.length < 4) return;
    setBusy(true);
    const ok = await unlock(value);
    setBusy(false);
    if (!ok) {
      const n = attempts + 1;
      setAttempts(n);
      setPin('');
      setShake((x) => x + 1);
      navigator.vibrate?.(60);
      // Progressive delay slows down guessing.
      if (n >= 5) setWaitUntil(Date.now() + Math.min(300, 15 * 2 ** (n - 5)) * 1000);
      setErr(n >= 5 ? 'Too many attempts' : 'Incorrect PIN');
      input.current?.focus();
    }
  };

  const enter = (value: string) => {
    if (waiting || busy) return;
    setErr('');
    const next = value.replace(/\D/g, '').slice(0, max);
    setPin(next);
    if (digits && next.length === digits) void submit(next);
  };

  const secs = Math.ceil((waitUntil - Date.now()) / 1000);
  const dots = digits ?? Math.max(4, pin.length);
  const shown = opening ? dots : pin.length;

  return (
    <div className={cx('lock tex-grain', opening && 'is-opening')} aria-hidden={opening || undefined}>
      <div className="lock-aura" aria-hidden>
        <span />
        <span />
      </div>
      <div className="lock-panel">
        <div className={cx('lock-mark', busy && 'is-busy')}>
          <Symbol size={30} />
        </div>
        <div className="lock-head">
          <h1 className="lock-title">Welcome back</h1>
          <p className="lock-sub">{digits ? 'Enter your 6-digit PIN' : 'Enter your PIN'}</p>
        </div>
        {/* One connected capsule that stretches behind the dots as digits arrive (continuous, never jumps). */}
        <div
          className={cx('pin-dots', err && !waiting && attempts > 0 && 'is-error', busy && 'is-checking', shake > 0 && (shake % 2 ? 'shake-a' : 'shake-b'))}
          style={{ '--n': busy ? dots : shown } as React.CSSProperties}
          aria-hidden
        >
          <span className="pin-fill" />
          {Array.from({ length: dots }).map((_, i) => (
            <span key={i} className={cx('pin-dot', (i < shown || busy) && 'is-filled')} style={{ '--i': i } as React.CSSProperties} />
          ))}
        </div>
        <input
          ref={input}
          className="pin-input"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          aria-label="PIN"
          autoFocus={finePointer()}
          value={pin}
          maxLength={max}
          disabled={waiting}
          onChange={(e) => enter(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <p className="lock-err" role="alert">
          {waiting ? `${err}. Try again in ${secs}s` : err}
        </p>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'].map((k, i) => {
            const style = { '--i': i } as React.CSSProperties;
            if (k === 'bio')
              return bio ? (
                <button key={k} className="key key-fn key-bio" style={style} aria-label="Use fingerprint" onClick={tryBio}>
                  <Icon name="fingerprint" size={26} />
                </button>
              ) : (
                <span key={k} />
              );
            if (k === 'del')
              return (
                <button key={k} className={cx('key key-fn', !pin && 'is-hidden')} style={style} aria-label="Delete" onClick={() => enter(pin.slice(0, -1))}>
                  <Icon name="chevronLeft" size={22} />
                </button>
              );
            return (
              <button key={k} className="key" style={style} disabled={waiting} onClick={() => enter(pin + k)}>
                {k}
              </button>
            );
          })}
        </div>
        {!digits && (
          <Button variant="primary" block onClick={() => submit()} loading={busy} disabled={pin.length < 4 || waiting}>
            Unlock
          </Button>
        )}
        <p className="lock-foot">
          <Icon name="lock" size={12} /> Encrypted on this device
        </p>
      </div>
    </div>
  );
}

export { parseMoney };
