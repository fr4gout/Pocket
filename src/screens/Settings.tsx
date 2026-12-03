import { useEffect, useState } from 'react';
import { appVersion, checkForUpdate, type AppUpdate } from '../lib/update';
import { refreshVault, repo, toast, updateSettings, useApp, wipeEverything, lockNow } from '../data/store';
import { Icon } from '../ui/icons';
import { Sheet, useConfirm, NativeSelect } from '../ui/overlay';
import { Badge, Button, Card, Field, PageHeader, SectionHead, Segmented, Switch, TextInput } from '../ui/primitives';
import { NAV, NAV_SECONDARY } from './Shell';

export function Settings() {
  const s = useApp((x) => x.settings);
  const [name, setName] = useState(s.name);
  return (
    <div className="page narrow">
      <PageHeader title="Settings" />
      <Card>
        <SectionHead title="Profile" />
        <Field label="Your name" hint="Used only for greetings and report covers">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== s.name && updateSettings({ name: name.trim() })} maxLength={40} />
        </Field>
      </Card>
      <Card>
        <SectionHead title="Appearance" />
        <div className="setting-list">
          <Row title="Theme" sub="Dark is POCKET's primary look">
            <Segmented size="sm" label="Theme" value={s.theme} onChange={(v) => updateSettings({ theme: v })} options={[{ value: 'dark', label: 'Dark', icon: 'moon' }, { value: 'light', label: 'Light', icon: 'sun' }, { value: 'system', label: 'System' }]} />
          </Row>
          <Row title="Glass effects" sub="Auto uses solid surfaces on low-power devices and when the system asks for less transparency">
            <Segmented size="sm" label="Glass effects" value={s.effects} onChange={(v) => updateSettings({ effects: v })} options={[{ value: 'auto', label: 'Auto' }, { value: 'full', label: 'Full' }, { value: 'reduced', label: 'Solid' }]} />
          </Row>
          <Row title="Colours" sub="Mono keeps everything grayscale and uses colour only for money in/out and alerts">
            <Segmented size="sm" label="Colours" value={s.palette ?? 'mono'} onChange={(v) => updateSettings({ palette: v })} options={[{ value: 'mono', label: 'Mono' }, { value: 'muted', label: 'Muted' }, { value: 'apple', label: 'Apple' }, { value: 'vivid', label: 'Vivid' }]} />
          </Row>
          <Row title="Reduce motion" sub="Turns off movement but keeps fades. Follows your system setting by default.">
            <Switch checked={s.motion === 'reduced'} onChange={(v) => updateSettings({ motion: v ? 'reduced' : 'system' })} label="Reduce motion" />
          </Row>
          <Row title="Hide amounts" sub="Mask balances when someone's looking over your shoulder (Ctrl ⇧ H)">
            <Switch checked={s.hideAmounts} onChange={(v) => updateSettings({ hideAmounts: v })} label="Hide amounts" />
          </Row>
        </div>
      </Card>
      <Card>
        <SectionHead title="Budget month" />
        <div className="setting-list">
          <Row title="Month starts on" sub="Pick your salary day to plan from payday to payday">
            <NativeSelect value={String(s.cycleStartDay)} onChange={(v) => updateSettings({ cycleStartDay: Number(v) })} options={Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? '1st (calendar month)' : `Day ${i + 1}` }))} />
          </Row>
          <Row title="Currency" sub="Bangladeshi taka, shown with lakh/crore grouping (৳1,00,000)">
            <Badge tone="outline">BDT ৳</Badge>
          </Row>
        </div>
      </Card>
      <Card>
        <SectionHead title="Keyboard" sub="Desktop shortcuts" />
        <ul className="shortcut-list">
          <li><span>Command palette</span><kbd className="kbd">Ctrl K</kbd></li>
          <li><span>New transaction</span><kbd className="kbd">N</kbd></li>
          <li><span>Save form</span><kbd className="kbd">Ctrl Enter</kbd></li>
          <li><span>Hide amounts</span><kbd className="kbd">Ctrl ⇧ H</kbd></li>
          <li><span>Lock</span><kbd className="kbd">Ctrl L</kbd></li>
          <li><span>Compact / full sidebar</span><kbd className="kbd">Ctrl B</kbd></li>
          <li><span>Full screen</span><kbd className="kbd">F11</kbd></li>
          <li><span>Back</span><kbd className="kbd">Alt ←</kbd></li>
          {NAV.map((n) => (
            <li key={n.path}><span>{n.label}</span><kbd className="kbd">Ctrl {n.key}</kbd></li>
          ))}
        </ul>
      </Card>
      <UpdatesCard />
      <p className="about">POCKET · works offline · your data stays on this device</p>
    </div>
  );
}

function UpdatesCard() {
  const [version, setVersion] = useState('');
  const [status, setStatus] = useState<'idle' | 'checking' | 'latest' | 'error' | 'installing'>('idle');
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  useEffect(() => void appVersion().then(setVersion), []);
  const check = async () => {
    setStatus('checking');
    try {
      const u = await checkForUpdate();
      setUpdate(u);
      setStatus(u ? 'idle' : 'latest');
    } catch {
      setStatus('error');
    }
  };
  const install = async () => {
    if (!update) return;
    setStatus('installing');
    try {
      await update.install();
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  };
  const sub = update
    ? `Version ${update.version} is ready. Your data stays on this device and is kept across updates.`
    : status === 'latest'
      ? "You're on the latest version"
      : status === 'error'
        ? "Couldn't reach GitHub. Check your connection and try again."
        : 'Updates come from GitHub Releases';
  return (
    <Card>
      <SectionHead title="App updates" />
      <div className="setting-list">
        <Row title={`POCKET ${version}`} sub={sub}>
          {update ? (
            <Button variant="primary" icon="download" onClick={install} disabled={status === 'installing'}>
              {status === 'installing' ? 'Updating…' : 'Update now'}
            </Button>
          ) : (
            <Button variant="secondary" onClick={check} disabled={status === 'checking'}>
              {status === 'checking' ? 'Checking…' : 'Check for updates'}
            </Button>
          )}
        </Row>
        {update?.notes && <UpdateNotes notes={update.notes} />}
      </div>
    </Card>
  );
}

/** "What's new" from the release: headings and bullets, rendered as plain text (never HTML). */
function UpdateNotes({ notes }: { notes: string }) {
  const lines = notes.split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <div className="update-notes">
      {lines.map((l, i) =>
        /^#+\s/.test(l) ? (
          <strong key={i}>{l.replace(/^#+\s*/, '')}</strong>
        ) : (
          <p key={i} className={/^[-*]\s/.test(l) ? 'is-item' : undefined}>
            {l.replace(/^[-*]\s*/, '').replace(/\*+/g, '')}
          </p>
        ),
      )}
    </div>
  );
}

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <span className="setting-text">
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
      </span>
      <span className="setting-control">{children}</span>
    </div>
  );
}

export function Security() {
  const s = useApp((x) => x.settings);
  const vault = useApp((x) => x.vault);
  const confirm = useConfirm();
  const [pinSheet, setPinSheet] = useState<'set' | 'change' | 'remove' | null>(null);

  const wipe = async () => {
    const ok = await confirm({
      title: 'Erase all data on this device?',
      body: 'Every account, transaction, budget, goal and the encryption key will be permanently destroyed. This cannot be undone. Make an encrypted backup first if you might need this data.',
      confirm: 'Erase everything',
      danger: true,
    });
    if (!ok) return;
    const sure = await confirm({ title: 'Are you absolutely sure?', body: 'There is no recovery after this.', confirm: 'Yes, erase', danger: true });
    if (sure) await wipeEverything();
  };

  return (
    <div className="page narrow">
      <PageHeader title="Privacy & security" />
      <Card>
        <SectionHead title="Data protection" />
        <div className="sec-status">
          <Icon name="shield" size={20} />
          <div>
            <strong>Encrypted at rest</strong>
            <p>{vault?.protection}</p>
          </div>
        </div>
        <ul className="sec-facts">
          <li><Icon name="check" size={14} /> Works fully offline. No account, no server, no analytics.</li>
          <li><Icon name="check" size={14} /> Nothing leaves this device unless you export or back it up yourself.</li>
          <li><Icon name="check" size={14} /> POCKET never asks for bank passwords, card PINs or OTPs, and won't store them.</li>
        </ul>
      </Card>
      <Card>
        <SectionHead title="App lock" />
        <div className="setting-list">
          <div className="setting-row">
            <span className="setting-text">
              <strong>PIN lock</strong>
              <small>{vault?.pinProtected ? 'Your PIN protects the encryption key itself. Without it the data cannot be decrypted.' : 'Without a PIN, the key is held by this device and anyone who can use it can open POCKET.'}</small>
            </span>
            <span className="setting-control">
              {vault?.pinProtected ? (
                <>
                  <Button size="sm" variant="secondary" onClick={() => setPinSheet('change')}>
                    Change
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPinSheet('remove')}>
                    Remove
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="primary" onClick={() => setPinSheet('set')}>
                  Set PIN
                </Button>
              )}
            </span>
          </div>
          {vault?.pinProtected && (
            <div className="setting-row">
              <span className="setting-text">
                <strong>Lock after</strong>
                <small>How long POCKET can sit in the background before asking for the PIN</small>
              </span>
              <span className="setting-control">
                <NativeSelect value={String(s.lockAfter)} onChange={(v) => updateSettings({ lockAfter: Number(v) })} options={[{ value: '0', label: 'Immediately' }, { value: '1', label: '1 minute' }, { value: '5', label: '5 minutes' }, { value: '15', label: '15 minutes' }]} />
              </span>
            </div>
          )}
          {vault?.biometricAvailable && vault.pinProtected && (
            <div className="setting-row">
              <span className="setting-text">
                <strong>Fingerprint unlock</strong>
                <small>Unlock with your fingerprint. Your PIN always works too.</small>
              </span>
              <Switch
                checked={vault.biometricEnabled}
                onChange={async (v) => {
                  try {
                    await repo.setBiometric(v);
                    await updateSettings({ biometric: v });
                    toast(v ? 'Fingerprint unlock is on' : 'Fingerprint unlock is off');
                  } catch {
                    toast("Fingerprint wasn't confirmed. Check one is added in Android settings, then try again.");
                  }
                  await refreshVault();
                }}
                label="Fingerprint unlock"
              />
            </div>
          )}
          {vault?.pinProtected && (
            <div className="setting-row">
              <span className="setting-text">
                <strong>Lock now</strong>
              </span>
              <Button size="sm" variant="secondary" icon="lock" onClick={() => lockNow()}>
                Lock
              </Button>
            </div>
          )}
        </div>
      </Card>
      <Card>
        <SectionHead title="Erase data" />
        <p className="form-note">Destroys the database and the key material on this device. Encrypted backups you've saved elsewhere are not affected.</p>
        <Button variant="danger" icon="trash" onClick={wipe}>
          Erase all data
        </Button>
      </Card>
      <PinSheet mode={pinSheet} onClose={() => setPinSheet(null)} />
    </div>
  );
}

function PinSheet({ mode, onClose }: { mode: 'set' | 'change' | 'remove' | null; onClose: () => void }) {
  const [oldPin, setOldPin] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const reset = () => {
    setOldPin('');
    setPin('');
    setPin2('');
    setErr('');
  };
  const save = async () => {
    if (mode !== 'remove') {
      if (!/^\d{6}$/.test(pin)) return setErr('Use exactly 6 digits');
      if (pin !== pin2) return setErr("PINs don't match");
    }
    setBusy(true);
    try {
      const ok = await repo.setPin(mode === 'set' ? null : oldPin, mode === 'remove' ? null : pin);
      if (!ok) return setErr('Current PIN is incorrect');
      await updateSettings(mode === 'remove' ? { lockEnabled: false, biometric: false } : { lockEnabled: true });
      await refreshVault();
      toast(mode === 'remove' ? 'PIN removed' : 'PIN saved. Your data has been re-encrypted.');
      reset();
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={!!mode}
      onClose={() => { reset(); onClose(); }}
      size="sm"
      material="elevated"
      title={mode === 'set' ? 'Set a PIN' : mode === 'change' ? 'Change PIN' : 'Remove PIN'}
      footer={
        <Button variant={mode === 'remove' ? 'danger' : 'primary'} onClick={save} loading={busy}>
          {mode === 'remove' ? 'Remove PIN' : 'Save PIN'}
        </Button>
      }
    >
      <div className="form-stack">
        {mode !== 'set' && (
          <Field label="Current PIN">
            <TextInput type="password" inputMode="numeric" autoComplete="current-password" value={oldPin} onChange={(e) => setOldPin(e.target.value.replace(/\D/g, '').slice(0, 8))} autoFocus />
          </Field>
        )}
        {mode !== 'remove' && (
          <>
            <Field label="New PIN" hint="6 digits">
              <TextInput type="password" inputMode="numeric" autoComplete="new-password" value={pin} maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus={mode === 'set'} />
            </Field>
            <Field label="Repeat PIN" error={err}>
              <TextInput type="password" inputMode="numeric" autoComplete="new-password" value={pin2} maxLength={6} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 6))} invalid={!!err} />
            </Field>
          </>
        )}
        {mode === 'remove' && err && <p className="field-error">{err}</p>}
        <p className="form-note">{mode === 'remove' ? 'The encryption key will be held by this device instead of being derived from your PIN.' : "If you forget your PIN there's no way to recover the data. Keep an encrypted backup."}</p>
      </div>
    </Sheet>
  );
}

/** Mobile "More" hub */
export function More() {
  const items = [...NAV.filter((n) => !['/overview', '/transactions'].includes(n.path)), ...NAV_SECONDARY];
  return (
    <div className="page">
      <PageHeader title="More" />
      <div className="card mat-solid list">
        {items.map((n) => (
          <a key={n.path} href={'#' + n.path} className="list-row more-row">
            <span className="glyph glyph-sm">
              <Icon name={n.icon} size={15} />
            </span>
            <span className="list-main">
              <span className="list-title">{n.label}</span>
            </span>
            <Icon name="chevronRight" size={16} className="muted" />
          </a>
        ))}
      </div>
    </div>
  );
}
