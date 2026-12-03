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

/** Key-order-independent comparison (SQLite returns columns in table order). */
function canon(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v as object).filter((k) => (v as any)[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon((v as any)[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error('FAILED: ' + msg);
}

export async function runStorageSelftest(repo: Repo): Promise<boolean> {
  try {
    await log('START');
    const st0 = await repo.status();
    if (st0.exists) await repo.wipe();
    await repo.create('123456');
    const ledger = sampleLedger();
    const snap: Snapshot = { version: 1, ledger, settings: { ...defaultSettings, name: 'CI', onboarded: true, lockEnabled: true } };
    await repo.replaceAll(snap);
    let back = await repo.load();
    check(back.ledger.transactions.length === ledger.transactions.length, `replaceAll/load round-trip (${back.ledger.transactions.length}/${ledger.transactions.length})`);
    check(back.ledger.accounts.length === ledger.accounts.length, 'accounts round-trip');
    check(back.settings.name === 'CI', 'settings round-trip');
    const t = ledger.transactions[0];
    for (const kind of ['accounts', 'categories', 'transactions', 'budgets', 'bills', 'goals', 'goalEntries', 'debts'] as const) {
      const a = [...(ledger[kind] as { id: string }[])].sort((x, y) => (x.id < y.id ? -1 : 1));
      const z = [...(back.ledger[kind] as { id: string }[])].sort((x, y) => (x.id < y.id ? -1 : 1));
      check(canon(a) === canon(z), `${kind} identical after round-trip`);
    }
    void t;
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
    check((await repo.unlock('000000')) === false, 'wrong PIN rejected');
    check((await repo.unlock('123456')) === true, 'correct PIN unlocks');
    back = await repo.load();
    check(back.ledger.transactions.length === ledger.transactions.length, 'data intact after unlock');
    await log('OK PIN lock/unlock');

    // Change PIN, then remove it
    check(await repo.setPin('123456', '567890'), 'change PIN');
    await repo.lock();
    check(await repo.unlock('567890'), 'new PIN unlocks');
    check(await repo.setPin('567890', null), 'remove PIN');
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
  '/overview', '/plan', '/transactions', '/accounts', '/check', '/budgets', '/bills', '/goals', '/reports',
  '/categories', '/csv', '/backup', '/security', '/settings', '/about', '/more', '/insights',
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
