import { useMemo, useRef, useState } from 'react';
import { mapImport, parseCsv, sortTx, toCsv, today, fmtDate, formatMoney, type ImportRow, type Transaction } from '../engine';
import { decryptBackup, encryptBackup, BackupError } from '../data/crypto';
import { defaultSettings, type Snapshot } from '../data/repo';
import { SnapshotZ } from '../data/schema';
import { commit, now, put, repo, replaceAll, snapshot, toast, uid, updateSettings, useApp } from '../data/store';
import { Symbol } from '../ui/brand';
import { Icon } from '../ui/icons';
import { useConfirm, NativeSelect } from '../ui/overlay';
import { Badge, Button, Card, Field, PageHeader, SectionHead, Segmented, TextInput, cx, withCur } from '../ui/primitives';

/* ════════════ CSV import & export ════════════ */

export function CsvScreen() {
  const ledger = useApp((s) => s.ledger);
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [skipDupes, setSkipDupes] = useState(true);
  const [fallbackAccount, setFallbackAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<'all' | 'year'>('all');

  const exportCsv = async () => {
    const xs = sortTx(ledger.transactions).filter((t) => scope === 'all' || t.date.startsWith(today().slice(0, 4)));
    const bytes = new TextEncoder().encode(toCsv(xs, ledger));
    const name = `pocket-transactions-${today()}.csv`;
    try {
      if (await repo.saveFile(name, bytes, 'text/csv')) toast(`Exported ${xs.length} transactions to ${name}`, undefined, 'ok');
    } catch (e) {
      toast(`Couldn't save the export: ${(e as Error)?.message ?? e}`, undefined, 'error');
    }
  };

  const onFile = async (f: File) => {
    setFileName(f.name);
    const text = await f.text();
    setRows(mapImport(parseCsv(text), ledger));
  };

  const prepared = useMemo(() => {
    if (!rows) return null;
    const resolved = rows.map((r) => {
      if (r.draft && r.missing?.account && fallbackAccount && !r.missing.toAccount) {
        return { ...r, draft: { ...r.draft, accountId: fallbackAccount }, error: undefined };
      }
      return r;
    });
    const ok = resolved.filter((r) => r.draft && !r.error && !(skipDupes && r.duplicate));
    return { resolved, ok, errors: resolved.filter((r) => r.error), dupes: resolved.filter((r) => r.duplicate) };
  }, [rows, fallbackAccount, skipDupes]);

  const doImport = async () => {
    if (!prepared) return;
    setBusy(true);
    const stamp = now();
    const ops = prepared.ok.map((r) => {
      const row: Transaction = { ...(r.draft as Transaction), id: uid(), createdAt: stamp, updatedAt: stamp };
      Object.keys(row).forEach((k) => (row as any)[k] === undefined && delete (row as any)[k]);
      return put('transactions', row);
    });
    try {
      // One atomic write: either the whole file lands or none of it.
      await commit(ops, { undoable: `Imported ${ops.length} transactions` });
      setRows(null);
      setFileName('');
    } finally {
      setBusy(false);
    }
  };

  const missingAccounts = rows ? [...new Set(rows.filter((r) => r.missing?.account).map((r) => r.missing!.account!))] : [];

  return (
    <div className="page">
      <PageHeader title="Import & export" sub="Move transactions in and out as CSV" />
      <div className="two-col">
        <Card>
          <SectionHead title="Export" sub="UTF-8 CSV that opens in Excel and Google Sheets" />
          <div className="form-stack">
            <Segmented label="Range" value={scope} onChange={setScope} options={[{ value: 'all', label: 'All time' }, { value: 'year', label: 'This year' }]} />
            <Button variant="primary" icon="download" onClick={exportCsv} disabled={!ledger.transactions.length}>
              Export transactions
            </Button>
            <p className="form-note">Cells that start with =, +, − or @ are escaped so a spreadsheet won't run them as formulas.</p>
          </div>
        </Card>
        <Card>
          <SectionHead title="Import" sub="Columns: date, type, amount, account, to_account, category, description, merchant" />
          {!rows ? (
            <button
              className="dropzone"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) onFile(f);
              }}
            >
              <Icon name="upload" size={22} />
              <strong>Choose a CSV file</strong>
              <span>or drop it here. Only “date” and “amount” are required. Dates can be YYYY-MM-DD or DD/MM/YYYY. With no “type” column, negative amounts are read as spending.</span>
            </button>
          ) : (
            <div className="form-stack">
              <div className="import-head">
                <Icon name="file" size={16} />
                <strong>{fileName}</strong>
                <Button variant="ghost" size="sm" onClick={() => { setRows(null); setFileName(''); }}>
                  Change
                </Button>
              </div>
              <div className="import-stats">
                <span>
                  <strong className="num">{prepared!.ok.length}</strong> ready
                </span>
                <span>
                  <strong className="num">{prepared!.dupes.length}</strong> possible duplicates
                </span>
                <span>
                  <strong className="num">{prepared!.errors.length}</strong> need attention
                </span>
              </div>
              {missingAccounts.length > 0 && (
                <Field label={`Unknown account${missingAccounts.length > 1 ? 's' : ''}: ${missingAccounts.join(', ')}`} hint="Put these rows into an existing account, or add the account first and re-import">
                  <NativeSelect value={fallbackAccount} onChange={setFallbackAccount} options={[{ value: '', label: 'Skip those rows' }, ...ledger.accounts.map((a) => ({ value: a.id, label: a.name }))]} />
                </Field>
              )}
              <label className="toggle-row">
                <span>
                  <strong>Skip duplicates</strong>
                  <small>Same date, type, amount, account and description as an existing entry</small>
                </span>
                <input type="checkbox" checked={skipDupes} onChange={(e) => setSkipDupes(e.target.checked)} className="checkbox" />
              </label>
              <div className="import-preview">
                <table>
                  <thead>
                    <tr>
                      <th>Line</th>
                      <th>Date</th>
                      <th>Description</th>
                      <th className="r">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prepared!.resolved.slice(0, 200).map((r) => (
                      <tr key={r.line} className={cx(r.error && 'is-error', r.duplicate && skipDupes && 'is-skip')}>
                        <td className="num muted">{r.line}</td>
                        <td className="num">{r.draft ? fmtDate(r.draft.date) : '—'}</td>
                        <td>{r.draft?.description || r.draft?.merchant || '—'}</td>
                        <td className="r num">{r.draft ? withCur(`${r.draft.type === 'expense' ? '−' : r.draft.type === 'transfer' ? '↔' : '+'} ${formatMoney(r.draft.amount)}`) : '—'}</td>
                        <td>{r.error ? <Badge tone="strong">{r.error}</Badge> : r.duplicate ? <Badge>Duplicate</Badge> : r.missing?.category ? <Badge tone="outline">No category</Badge> : <Badge tone="outline">OK</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button variant="primary" icon="upload" onClick={doImport} loading={busy} disabled={!prepared!.ok.length}>
                Import {prepared!.ok.length} transactions
              </Button>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onFile(f);
            }}
          />
        </Card>
      </div>
    </div>
  );
}

/* ════════════ Backup & restore ════════════ */

export function BackupScreen() {
  const settings = useApp((s) => s.settings);
  const ledger = useApp((s) => s.ledger);
  const confirm = useConfirm();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePass, setRestorePass] = useState('');
  const [restoreErr, setRestoreErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const make = async () => {
    if (pass.length < 8) return setErr('Use at least 8 characters');
    if (pass !== pass2) return setErr('Passphrases don’t match');
    setErr('');
    setBusy(true);
    try {
      const snap = snapshot();
      const bytes = await encryptBackup(JSON.stringify(snap), pass);
      const name = `pocket-backup-${today()}.pocket`;
      if (await repo.saveFile(name, bytes, 'application/octet-stream')) {
        await updateSettings({ lastBackupAt: new Date().toISOString() });
        toast(`Backup saved: ${name}`, undefined, 'ok');
        setPass('');
        setPass2('');
      } else {
        toast('Backup cancelled. Nothing was saved.');
      }
    } catch (e) {
      toast(`Couldn't save the backup: ${(e as Error)?.message ?? e}`, undefined, 'error');
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!restoreFile) return;
    setBusy(true);
    setRestoreErr('');
    try {
      const json = await decryptBackup(new Uint8Array(await restoreFile.arrayBuffer()), restorePass);
      const parsed = SnapshotZ.safeParse(JSON.parse(json));
      if (!parsed.success) throw new BackupError(`Backup failed validation: ${parsed.error.issues[0]?.message ?? 'invalid data'}`);
      const data = parsed.data;
      const ok = await confirm({
        title: 'Replace all data?',
        body: `This backup has ${data.ledger.transactions.length} transactions and ${data.ledger.accounts.length} accounts. Everything currently in POCKET (${ledger.transactions.length} transactions) will be replaced. Make a backup first if you're not sure.`,
        confirm: 'Replace and restore',
        danger: true,
      });
      if (!ok) return;
      const snap: Snapshot = { version: 1, ledger: data.ledger as any, settings: { ...defaultSettings, ...settings, ...data.settings, onboarded: true, lockEnabled: settings.lockEnabled, biometric: settings.biometric } };
      await replaceAll(snap);
      toast('Backup restored', undefined, 'ok');
      setRestoreFile(null);
      setRestorePass('');
    } catch (e) {
      setRestoreErr(e instanceof BackupError ? e.message : e instanceof SyntaxError ? 'The backup content is damaged.' : String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader title="Backup & restore" sub="Encrypted backups you control. Nothing is uploaded anywhere." />
      <section className="backup-cover tex-grain">
        <Symbol size={36} />
        <div>
          <h2>Encrypted backup</h2>
          <p>
            AES-256-GCM, key derived from your passphrase (PBKDF2-SHA256, 600,000 rounds). The same file restores on Windows and Android.
            {settings.lastBackupAt ? ` Last backup: ${fmtDate(settings.lastBackupAt.slice(0, 10), 'long')}.` : ' No backup made yet.'}
          </p>
        </div>
        <span className="backup-wm" aria-hidden>
          POCKET
        </span>
      </section>
      <div className="two-col">
        <Card>
          <SectionHead title="Create backup" />
          <div className="form-stack">
            <Field label="Passphrase" error={err} hint="If you forget it, the backup can't be opened. Nobody can recover it.">
              <TextInput type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" invalid={!!err} />
            </Field>
            <Field label="Repeat passphrase">
              <TextInput type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" />
            </Field>
            <Button variant="primary" icon="archive" onClick={make} loading={busy}>
              Save encrypted backup
            </Button>
          </div>
        </Card>
        <Card>
          <SectionHead title="Restore" />
          <div className="form-stack">
            {restoreFile ? (
              <div className="import-head">
                <Icon name="file" size={16} />
                <strong>{restoreFile.name}</strong>
                <Button variant="ghost" size="sm" onClick={() => setRestoreFile(null)}>
                  Change
                </Button>
              </div>
            ) : (
              <button className="dropzone dropzone-sm" onClick={() => fileRef.current?.click()}>
                <Icon name="upload" size={20} />
                <strong>Choose a .pocket backup</strong>
              </button>
            )}
            <input ref={fileRef} type="file" accept=".pocket,application/octet-stream" hidden onChange={(e) => { setRestoreFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
            <Field label="Backup passphrase" error={restoreErr}>
              <TextInput type="password" value={restorePass} onChange={(e) => setRestorePass(e.target.value)} invalid={!!restoreErr} />
            </Field>
            <Button variant="secondary" icon="refund" onClick={restore} disabled={!restoreFile || !restorePass} loading={busy}>
              Restore from backup
            </Button>
            <p className="form-note">Every record is checked before anything is replaced: amounts, dates, and links between accounts, categories and transactions. The replacement happens in one step.</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

export { commit };
