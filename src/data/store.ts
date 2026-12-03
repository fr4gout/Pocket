import { useSyncExternalStore } from 'react';
import { emptyLedger, postDueBills, today, type Ledger } from '../engine';
import { applyOps, defaultSettings, type Op, type Repo, type Settings, type Snapshot, type VaultStatus } from './repo';
import { TauriRepo, isTauri } from './tauriRepo';
import { WebRepo } from './webRepo';

export type Phase = 'boot' | 'welcome' | 'locked' | 'ready' | 'error';

export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
  tone?: 'ok' | 'error';
}

export interface AppState {
  phase: Phase;
  vault: VaultStatus | null;
  ledger: Ledger;
  settings: Settings;
  toasts: Toast[];
  error?: string;
}

export const repo: Repo = isTauri() ? new TauriRepo() : new WebRepo();

let state: AppState = {
  phase: 'boot',
  vault: null,
  ledger: emptyLedger(),
  settings: { ...defaultSettings },
  toasts: [],
};

const listeners = new Set<() => void>();
const set = (patch: Partial<AppState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const getState = () => state;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useApp<T>(select: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

export const uid = (): string =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15) >> 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

export const now = () => new Date().toISOString();

/* ── Toasts ── */
let toastSeq = 0;
export function toast(message: string, action?: Toast['action'], tone?: Toast['tone']) {
  const id = ++toastSeq;
  set({ toasts: [...state.toasts, { id, message, action, tone }].slice(-3) });
  setTimeout(() => dismissToast(id), action ? 6000 : tone ? 4500 : 3200);
}
export function dismissToast(id: number) {
  set({ toasts: state.toasts.filter((t) => t.id !== id) });
}

/* ── Lifecycle ── */

export async function boot() {
  try {
    const vault = await repo.status();
    if (!vault.exists) return set({ vault, phase: 'welcome' });
    if (!vault.pinProtected) {
      // Device-key protected: open straight away.
      const ok = await repo.unlock(null);
      if (ok) return afterUnlock();
    }
    set({ vault, phase: 'locked' });
  } catch (e) {
    set({ phase: 'error', error: String(e) });
  }
}

async function afterUnlock() {
  const snap = await repo.load();
  const vault = await repo.status();
  // Merge with defaults so data written by an older version (or an empty settings row) is always complete.
  set({ vault, ledger: { ...emptyLedger(), ...snap.ledger }, settings: { ...defaultSettings, ...(snap.settings ?? {}) }, phase: 'ready' });
  await runRecurring();
}

export async function createVault(pin: string | null, initial: Snapshot) {
  await repo.create(pin);
  await repo.replaceAll(initial);
  await afterUnlock();
}

export async function unlock(pin: string | null): Promise<boolean> {
  const ok = await repo.unlock(pin);
  if (ok) await afterUnlock();
  return ok;
}

export async function unlockBiometric(): Promise<boolean> {
  const ok = await repo.unlockBiometric();
  if (ok) await afterUnlock();
  return ok;
}

export async function lockNow() {
  if (!state.vault?.pinProtected) return;
  await repo.lock();
  set({ phase: 'locked', ledger: emptyLedger() });
}

/** Post auto-pay bills that fell due while the app was closed. */
async function runRecurring() {
  const { transactions, bills } = postDueBills(state.ledger.bills, today(), uid, now());
  if (!transactions.length) return;
  await commit([
    ...transactions.map((row) => ({ op: 'put' as const, kind: 'transactions' as const, row: row as any })),
    ...bills.map((row) => ({ op: 'put' as const, kind: 'bills' as const, row: row as any })),
  ]);
  toast(`Posted ${transactions.length} scheduled payment${transactions.length === 1 ? '' : 's'}`);
}

/* ── Mutations: optimistic, atomic, reverted on failure ── */

export async function commit(ops: Op[], opts: { undoable?: string } = {}) {
  if (!ops.length) return;
  const before = state.ledger;
  set({ ledger: applyOps(before, ops) });
  try {
    await repo.commit(ops);
  } catch (e) {
    set({ ledger: before });
    toast("Couldn't save. Your data wasn't changed.");
    throw e;
  }
  if (opts.undoable) {
    const inverse = invert(before, ops);
    toast(opts.undoable, { label: 'Undo', run: () => void commit(inverse) });
  }
}

function invert(before: Ledger, ops: Op[]): Op[] {
  const inv: Op[] = [];
  for (const o of [...ops].reverse()) {
    const arr = before[o.kind] as { id: string }[];
    const id = o.op === 'put' ? o.row.id : o.id;
    const prev = arr.find((r) => r.id === id);
    inv.push(prev ? { op: 'put', kind: o.kind, row: prev as any } : { op: 'del', kind: o.kind, id });
  }
  return inv;
}

export const put = <K extends keyof Ledger>(kind: K, row: Ledger[K][number]): Op => ({ op: 'put', kind, row: row as any });
export const del = (kind: keyof Ledger, id: string): Op => ({ op: 'del', kind, id });

export async function updateSettings(patch: Partial<Settings>) {
  const next = { ...state.settings, ...patch };
  const prev = state.settings;
  set({ settings: next });
  try {
    await repo.saveSettings(next);
  } catch {
    set({ settings: prev });
    toast("Couldn't save settings");
  }
}

export async function replaceAll(snapshot: Snapshot) {
  await repo.replaceAll(snapshot);
  set({ ledger: snapshot.ledger, settings: snapshot.settings });
}

export async function refreshVault() {
  set({ vault: await repo.status() });
}

export async function wipeEverything() {
  await repo.wipe();
  set({ phase: 'welcome', ledger: emptyLedger(), settings: { ...defaultSettings }, vault: await repo.status() });
}

export function snapshot(): Snapshot {
  return { version: 1, ledger: state.ledger, settings: state.settings };
}
