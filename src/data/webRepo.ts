/**
 * Browser fallback storage (used for `npm run dev` in a browser and for visual QA).
 * The native apps use SQLite + SQLCipher through Rust (see tauriRepo.ts / src-tauri).
 *
 * The whole snapshot is encrypted with AES-256-GCM before it touches IndexedDB.
 * - With a PIN: the data key is wrapped by a PBKDF2-derived key; nothing usable is stored in clear.
 * - Without a PIN: the data key is stored as a non-extractable CryptoKey. This protects against
 *   copying the raw database files, not against code running in the same origin.
 */
import { emptyLedger } from '../engine';
import { aesDecrypt, aesEncrypt, deriveKey, randomBytes, utf8 } from './crypto';
import { applyOps, defaultSettings, type Op, type Repo, type Settings, type Snapshot, type VaultStatus } from './repo';

const DB = 'pocket';
const STORE = 'vault';

interface VaultRecord {
  v: 1;
  pin: boolean;
  salt?: Uint8Array; // PBKDF2 salt when PIN-protected
  wrapIv?: Uint8Array;
  wrapped?: Uint8Array; // raw data key encrypted by PIN key
  deviceKey?: CryptoKey; // non-extractable data key when not PIN-protected
  iv: Uint8Array;
  data: Uint8Array;
}

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function get<T>(key: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((res, rej) => {
    const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    r.onsuccess = () => res(r.result as T | undefined);
    r.onerror = () => rej(r.error);
  });
}

async function put(key: string, value: unknown): Promise<void> {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

async function del(key: string): Promise<void> {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export class WebRepo implements Repo {
  readonly platform = 'web' as const;
  private key: CryptoKey | null = null;
  private snap: Snapshot | null = null;
  private queue: Promise<void> = Promise.resolve();

  async status(): Promise<VaultStatus> {
    const rec = await get<VaultRecord>('main');
    return {
      exists: !!rec,
      locked: !!rec && !this.key,
      pinProtected: !!rec?.pin,
      biometricAvailable: false,
      biometricEnabled: false,
      pinDigits: rec?.pin ? 6 : null,
      protection: rec?.pin
        ? 'AES-256-GCM, key derived from your PIN (PBKDF2, 600k rounds)'
        : 'AES-256-GCM with a key held by this browser',
    };
  }

  async create(pin: string | null): Promise<void> {
    const raw = randomBytes(32);
    const dataKey = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
    this.key = dataKey;
    this.snap = { version: 1, ledger: emptyLedger(), settings: { ...defaultSettings } };
    const rec = await this.wrap(raw, pin);
    await this.persist(rec);
  }

  private async wrap(raw: Uint8Array, pin: string | null): Promise<Partial<VaultRecord>> {
    if (pin) {
      const salt = randomBytes(16);
      const k = await deriveKey(pin, salt);
      const { iv, data } = await aesEncrypt(k, raw);
      return { v: 1, pin: true, salt, wrapIv: iv, wrapped: data, deviceKey: undefined };
    }
    const deviceKey = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { v: 1, pin: false, deviceKey, salt: undefined, wrapIv: undefined, wrapped: undefined };
  }

  private async persist(header?: Partial<VaultRecord>): Promise<void> {
    if (!this.key || !this.snap) throw new Error('Vault locked');
    const prev = header ? undefined : await get<VaultRecord>('main');
    const { iv, data } = await aesEncrypt(this.key, utf8.enc(JSON.stringify(this.snap)));
    const rec = { ...(prev ?? {}), ...(header ?? {}), iv, data } as VaultRecord;
    await put('main', rec);
  }

  async unlock(pin: string | null): Promise<boolean> {
    const rec = await get<VaultRecord>('main');
    if (!rec) return false;
    try {
      let dataKey: CryptoKey;
      if (rec.pin) {
        if (!pin || !rec.salt || !rec.wrapIv || !rec.wrapped) return false;
        const k = await deriveKey(pin, rec.salt);
        const raw = await aesDecrypt(k, rec.wrapIv, rec.wrapped);
        dataKey = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
        raw.fill(0);
      } else {
        if (!rec.deviceKey) return false;
        dataKey = rec.deviceKey;
      }
      const json = utf8.dec(await aesDecrypt(dataKey, rec.iv, rec.data));
      const parsed = JSON.parse(json) as Snapshot;
      this.key = dataKey;
      this.snap = { version: 1, ledger: { ...emptyLedger(), ...parsed.ledger }, settings: { ...defaultSettings, ...parsed.settings } };
      return true;
    } catch {
      return false;
    }
  }

  async unlockBiometric(): Promise<boolean> {
    return false;
  }

  async lock(): Promise<void> {
    await this.queue;
    this.key = null;
    this.snap = null;
  }

  async load(): Promise<Snapshot> {
    if (!this.snap) throw new Error('Vault locked');
    return structuredClone(this.snap);
  }

  /** Writes are serialised so a fast sequence of edits can't interleave. */
  private enqueue(fn: () => Promise<void>): Promise<void> {
    const p = this.queue.then(fn);
    this.queue = p.catch(() => {});
    return p;
  }

  commit(ops: Op[]): Promise<void> {
    return this.enqueue(async () => {
      if (!this.snap) throw new Error('Vault locked');
      const before = this.snap;
      this.snap = { ...before, ledger: applyOps(before.ledger, ops) };
      try {
        await this.persist();
      } catch (e) {
        this.snap = before;
        throw e;
      }
    });
  }

  saveSettings(settings: Settings): Promise<void> {
    return this.enqueue(async () => {
      if (!this.snap) throw new Error('Vault locked');
      this.snap = { ...this.snap, settings };
      await this.persist();
    });
  }

  replaceAll(snapshot: Snapshot): Promise<void> {
    return this.enqueue(async () => {
      this.snap = structuredClone(snapshot);
      await this.persist();
    });
  }

  async setPin(oldPin: string | null, newPin: string | null): Promise<boolean> {
    const rec = await get<VaultRecord>('main');
    if (!rec || !this.snap) return false;
    // Verify the old secret before re-keying.
    const probe = new WebRepo();
    if (!(await probe.unlock(oldPin))) return false;
    const raw = randomBytes(32);
    this.key = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const header = await this.wrap(raw, newPin);
    raw.fill(0);
    await this.enqueue(() => this.persist(header));
    return true;
  }

  async setBiometric(): Promise<void> {}

  async wipe(): Promise<void> {
    await del('main');
    this.key = null;
    this.snap = null;
  }

  async saveFile(name: string, bytes: Uint8Array, mime: string): Promise<boolean> {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  }
}
