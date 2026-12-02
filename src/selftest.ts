/**
 * Native smoke test, run by CI against the real built app (Tauri + Rust + SQLCipher).
 * Only active when the Rust side reports POCKET_SELFTEST is set. It exercises the
 * storage contract end to end, then tours every screen so CI can screenshot each one.
 */
import { emptyLedger } from './engine';
import { defaultSettings, type Snapshot } from './data/repo';
import { sampleLedger } from './data/seed';
import type { Repo } from './data/repo';

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
const invoke: Invoke = (cmd, args) => window.__TAURI_INTERNALS__!.invoke(cmd, args);

export async function selftestEnabled(): Promise<boolean> {
  try {
    return !!window.__TAURI_INTERNALS__ && (await invoke<boolean>('selftest_enabled'));
  } catch {
    return false;
  }
}

export const log = (line: string) => invoke('selftest_log', { line }).catch(() => {});

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error('FAILED: ' + msg);
}

export async function runStorageSelftest(repo: Repo): Promise<boolean> {
  try {
    await log('START');
    const st0 = await repo.status();
    if (st0.exists) await repo.wipe();
    await repo.create('1234');
    const ledger = sampleLedger();
    const snap: Snapshot = { version: 1, ledger, settings: { ...defaultSettings, name: 'CI', onboarded: true, lockEnabled: true } };
    await repo.replaceAll(snap);
    let back = await repo.load();
    check(back.ledger.transactions.length === ledger.transactions.length, `replaceAll/load round-trip (${back.ledger.transactions.length}/${ledger.transactions.length})`);
    check(back.ledger.accounts.length === ledger.accounts.length, 'accounts round-trip');
    check(back.settings.name === 'CI', 'settings round-trip');
    const t = ledger.transactions[0];
    check(JSON.stringify(back.ledger.transactions.find((x) => x.id === t.id)) === JSON.stringify(t), 'transaction fields identical after round-trip');
    await log('OK round-trip ' + back.ledger.transactions.length + ' transactions');

    // Atomic commit: a batch with a dangling reference must be rejected entirely.
    let rejected = false;
    try {
      await repo.commit([
        { op: 'put', kind: 'categories', row: { id: 'ci-cat', name: 'CI', kind: 'expense', icon: 'tag', archived: false } },
        { op: 'put', kind: 'transactions', row: { ...t, id: 'ci-bad', accountId: 'does-not-exist' } as any },
      ]);
    } catch {
      rejected = true;
    }
    back = await repo.load();
    check(rejected, 'foreign key violation rejected');
    check(!back.ledger.categories.some((c) => c.id === 'ci-cat'), 'rejected batch left no partial writes');
    await log('OK atomic batch rejected with no partial writes');

    // PIN lock
    await repo.lock();
    check((await repo.status()).locked, 'locked after lock()');
    check((await repo.unlock('0000')) === false, 'wrong PIN rejected');
    check((await repo.unlock('1234')) === true, 'correct PIN unlocks');
    back = await repo.load();
    check(back.ledger.transactions.length === ledger.transactions.length, 'data intact after unlock');
    await log('OK PIN lock/unlock');

    // Change PIN, then remove it
    check(await repo.setPin('1234', '5678'), 'change PIN');
    await repo.lock();
    check(await repo.unlock('5678'), 'new PIN unlocks');
    check(await repo.setPin('5678', null), 'remove PIN');
    await repo.lock();
    check(await repo.unlock(null), 'device key unlocks without PIN');
    await log('OK change/remove PIN');

    // Leave sample data in place, unlocked, for the screen tour.
    await repo.saveSettings({ ...back.settings, lockEnabled: false, name: 'Nabil' });
    void emptyLedger;
    await log('PASS storage');
    return true;
  } catch (e) {
    await log('FAIL ' + String((e as Error)?.message ?? e));
    return false;
  }
}

export const TOUR = [
  '/overview', '/plan', '/transactions', '/accounts', '/budgets', '/bills', '/goals', '/reports',
  '/categories', '/csv', '/backup', '/security', '/settings', '/more', '/insights',
];

export async function tour() {
  await new Promise((r) => setTimeout(r, 2500));
  for (const p of TOUR) {
    window.location.hash = p;
    await new Promise((r) => setTimeout(r, 1800));
    await log('SCREEN ' + p.slice(1));
    await new Promise((r) => setTimeout(r, 1200));
  }
  await log('TOUR DONE');
}
