import { useEffect, useRef, useState } from 'react';
import { ACCOUNT_TYPE_LABEL, parseMoney, type AccountType } from '../engine';
import { defaultSettings } from '../data/repo';
import { sampleLedger, starterLedger } from '../data/seed';
import { createVault, now, uid, unlock, unlockBiometric, useApp } from '../data/store';
import { Lockup, Symbol } from '../ui/brand';
import { ACCOUNT_ICON, Icon } from '../ui/icons';
import { ACCOUNT_COLOR } from '../ui/colors';
import { Button, Field, Glyph, MoneyInput, TextInput, cx } from '../ui/primitives';

type Step = 'welcome' | 'name' | 'account' | 'protect' | 'done';

/** On touch screens don't pop the keyboard automatically — it would cover the step's buttons. */
const finePointer = () =>
  typeof window !== 'undefined' && navigator.maxTouchPoints === 0 && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export function Onboarding() {
  const [step, setStep] = useState<Step>('welcome');
  const [name, setName] = useState('');
  const [accType, setAccType] = useState<AccountType>('bank');
  const [accName, setAccName] = useState('');
  const [accBal, setAccBal] = useState<number | null>(null);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState(false);

  const steps: Step[] = ['welcome', 'name', 'account', 'protect'];
  const idx = steps.indexOf(step);

  const finish = async (withPin: boolean) => {
    if (withPin) {
      if (!/^\d{4,8}$/.test(pin)) return setErr('Use 4 to 8 digits');
      if (pin !== pin2) return setErr("PINs don't match");
    }
    setErr('');
    setBusy(true);
    try {
      const ledger = sample ? sampleLedger() : starterLedger();
      if (!sample && accName.trim()) {
        ledger.accounts.push({ id: uid(), name: accName.trim(), type: accType, openingBalance: accType === 'credit' ? -(accBal ?? 0) : accBal ?? 0, archived: false, createdAt: now(), sort: 0, ...(accType === 'credit' ? { creditLimit: 0 } : {}) });
      }
      await createVault(withPin ? pin : null, {
        version: 1,
        ledger,
        settings: { ...defaultSettings, name: name.trim(), onboarded: true, lockEnabled: withPin },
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
      <div className="onb-panel mat-elevated" key={step}>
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
          <form className="onb-step" onSubmit={(e) => { e.preventDefault(); setStep('protect'); }}>
            <h1 className="onb-h">Where is your money?</h1>
            <p className="onb-sub">Add one account to start. You can add the rest later.</p>
            <div className="type-grid">
              {(Object.keys(ACCOUNT_TYPE_LABEL) as AccountType[]).map((t) => (
                <button key={t} type="button" className={cx('type-tile', accType === t && 'is-active')} onClick={() => { setAccType(t); if (!accName || Object.values(ACCOUNT_TYPE_LABEL).includes(accName)) setAccName(ACCOUNT_TYPE_LABEL[t]); }} aria-pressed={accType === t}>
                  <Glyph icon={ACCOUNT_ICON[t]} size="sm" color={ACCOUNT_COLOR[t]} />
                  <span>{ACCOUNT_TYPE_LABEL[t]}</span>
                </button>
              ))}
            </div>
            <div className="form-row">
              <Field label="Account name">
                <TextInput value={accName} onChange={(e) => setAccName(e.target.value)} placeholder={ACCOUNT_TYPE_LABEL[accType]} maxLength={40} />
              </Field>
              <Field label={accType === 'credit' ? 'Currently owed' : 'Balance today'}>
                <MoneyInput value={accBal} onChange={setAccBal} />
              </Field>
            </div>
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
              <Field label="PIN" hint="4–8 digits">
                <TextInput type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} autoFocus={finePointer()} />
              </Field>
              <Field label="Repeat PIN" error={err}>
                <TextInput type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 8))} invalid={!!err} />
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

export function LockScreen() {
  const vault = useApp((s) => s.vault);
  const biometric = useApp((s) => s.settings.biometric);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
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

  useEffect(() => {
    if (vault?.biometricAvailable && biometric) void unlockBiometric();
  }, [vault?.biometricAvailable, biometric]);

  const submit = async (value = pin) => {
    if (waiting || busy || value.length < 4) return;
    setBusy(true);
    const ok = await unlock(value);
    setBusy(false);
    if (!ok) {
      const n = attempts + 1;
      setAttempts(n);
      setPin('');
      // Progressive delay slows down guessing.
      if (n >= 5) setWaitUntil(Date.now() + Math.min(300, 15 * 2 ** (n - 5)) * 1000);
      setErr(n >= 5 ? 'Too many attempts' : 'Incorrect PIN');
      input.current?.focus();
    }
  };

  const secs = Math.ceil((waitUntil - Date.now()) / 1000);

  return (
    <div className="lock tex-grain">
      <div className="lock-panel">
        <Lockup size={30} />
        <p className="lock-sub">Enter your PIN to unlock</p>
        <div className={cx('pin-dots', err && 'is-error')} aria-hidden>
          {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
            <span key={i} className={cx(i < pin.length && 'is-filled')} />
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
          disabled={waiting}
          onChange={(e) => {
            setErr('');
            setPin(e.target.value.replace(/\D/g, '').slice(0, 8));
          }}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <p className="lock-err" role="alert">
          {waiting ? `${err}. Try again in ${secs}s` : err}
        </p>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'].map((k) =>
            k === 'bio' ? (
              vault?.biometricAvailable && biometric ? (
                <button key={k} className="key key-fn" aria-label="Use fingerprint" onClick={() => unlockBiometric()}>
                  <Icon name="fingerprint" size={22} />
                </button>
              ) : (
                <span key={k} />
              )
            ) : k === 'del' ? (
              <button key={k} className="key key-fn" aria-label="Delete" onClick={() => setPin((p) => p.slice(0, -1))}>
                <Icon name="chevronLeft" size={20} />
              </button>
            ) : (
              <button
                key={k}
                className="key"
                disabled={waiting}
                onClick={() => {
                  setErr('');
                  const next = (pin + k).slice(0, 8);
                  setPin(next);
                }}
              >
                {k}
              </button>
            ),
          )}
        </div>
        <Button variant="primary" block onClick={() => submit()} loading={busy} disabled={pin.length < 4 || waiting}>
          Unlock
        </Button>
      </div>
    </div>
  );
}

export { parseMoney };
