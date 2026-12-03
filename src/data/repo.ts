import type { Ledger } from '../engine';

export type Kind = keyof Ledger;

export const KINDS: Kind[] = ['accounts', 'categories', 'transactions', 'budgets', 'bills', 'goals', 'goalEntries', 'debts'];

export type Op =
  | { op: 'put'; kind: Kind; row: { id: string } & Record<string, unknown> }
  | { op: 'del'; kind: Kind; id: string };

export interface Settings {
  name: string;
  theme: 'dark' | 'light' | 'system';
  /** auto = full glass on capable devices, solid on low-end / reduced-transparency */
  effects: 'auto' | 'full' | 'reduced';
  motion: 'system' | 'reduced';
  /** Colour palette. 'mono' = grayscale with colour only for money direction and alerts. */
  palette: 'mono' | 'muted' | 'apple' | 'vivid';
  /** Day the budget month starts (1 = calendar month, 25 = salary cycle). */
  cycleStartDay: number;
  lockEnabled: boolean;
  biometric: boolean;
  /** Minutes in background before the app locks; 0 = immediately. */
  lockAfter: number;
  hideAmounts: boolean;
  /** Desktop sidebar: full labels or a compact icon rail. */
  sidebar?: 'expanded' | 'compact';
  onboarded: boolean;
  lastBackupAt?: string;
  /** Account id → ISO timestamp of the last balance check. */
  checkedAt?: Record<string, string>;
  /** Balance-check reminder hidden through this date (YYYY-MM-DD). */
  checkSnoozedUntil?: string;
}

export const defaultSettings: Settings = {
  name: '',
  theme: 'dark',
  effects: 'auto',
  motion: 'system',
  palette: 'mono',
  cycleStartDay: 1,
  lockEnabled: false,
  biometric: false,
  lockAfter: 1,
  hideAmounts: false,
  onboarded: false,
};

export interface Snapshot {
  version: 1;
  ledger: Ledger;
  settings: Settings;
}

export interface VaultStatus {
  exists: boolean;
  locked: boolean;
  /** Whether the vault key is protected by a PIN. */
  pinProtected: boolean;
  biometricAvailable: boolean;
  /** Fingerprint unlock is set up (readable while locked). */
  biometricEnabled: boolean;
  /** 6 when the PIN is known to be 6 digits; null for older PINs (4–8 digits). */
  pinDigits: number | null;
  /** Human description of how data is protected on this platform. */
  protection: string;
}

/**
 * Storage contract shared by the Tauri (SQLite + SQLCipher) and web fallback implementations.
 * Every `commit` is atomic: either all ops land or none do.
 */
export interface Repo {
  readonly platform: 'tauri' | 'web';
  status(): Promise<VaultStatus>;
  /** Create a new empty vault. `pin` null → device-key protection only. */
  create(pin: string | null): Promise<void>;
  unlock(pin: string | null): Promise<boolean>;
  unlockBiometric(): Promise<boolean>;
  lock(): Promise<void>;
  load(): Promise<Snapshot>;
  commit(ops: Op[]): Promise<void>;
  saveSettings(settings: Settings): Promise<void>;
  replaceAll(snapshot: Snapshot): Promise<void>;
  setPin(oldPin: string | null, newPin: string | null): Promise<boolean>;
  setBiometric(enabled: boolean): Promise<void>;
  /** Irreversibly erase the vault and key material. */
  wipe(): Promise<void>;
  /** Save bytes to a user-chosen file (native dialog on Tauri, download in browser). */
  saveFile(name: string, bytes: Uint8Array, mime: string): Promise<boolean>;
}

export function applyOps(ledger: Ledger, ops: Op[]): Ledger {
  const next: Ledger = { ...ledger };
  const touched = new Set<Kind>();
  for (const o of ops) {
    if (!touched.has(o.kind)) {
      (next as any)[o.kind] = [...(next as any)[o.kind]];
      touched.add(o.kind);
    }
    const arr = (next as any)[o.kind] as { id: string }[];
    if (o.op === 'put') {
      const i = arr.findIndex((r) => r.id === o.row.id);
      if (i >= 0) arr[i] = o.row as any;
      else arr.push(o.row as any);
    } else {
      const i = arr.findIndex((r) => r.id === o.id);
      if (i >= 0) arr.splice(i, 1);
    }
  }
  return next;
}
