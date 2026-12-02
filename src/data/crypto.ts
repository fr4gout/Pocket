/**
 * Portable encryption used for backups (both platforms) and the web fallback vault.
 * AES-256-GCM with keys derived by PBKDF2-SHA256 (600k iterations, OWASP 2023+).
 * Backups made on Windows restore on Android and vice versa.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ITERATIONS = 600_000;

export function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export async function deriveKey(secret: string, salt: Uint8Array, usages: KeyUsage[] = ['encrypt', 'decrypt']): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

/** WebCrypto rejects an explicit `additionalData: undefined`, so only set it when present. */
function gcm(iv: Uint8Array, aad?: Uint8Array): AesGcmParams {
  return aad ? { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource } : { name: 'AES-GCM', iv: iv as BufferSource };
}

export async function aesEncrypt(key: CryptoKey, plain: Uint8Array, aad?: Uint8Array): Promise<{ iv: Uint8Array; data: Uint8Array }> {
  const iv = randomBytes(12);
  const data = new Uint8Array(
    await crypto.subtle.encrypt(gcm(iv, aad), key, plain as BufferSource),
  );
  return { iv, data };
}

export async function aesDecrypt(key: CryptoKey, iv: Uint8Array, data: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.decrypt(gcm(iv, aad), key, data as BufferSource),
  );
}

/* ── Backup file format ──────────────────────────────────────────
   "POCKETBK" (8) | version u8 (1) | salt (16) | iv (12) | ciphertext…
   Header bytes are authenticated as AES-GCM additional data. */

const MAGIC = enc.encode('POCKETBK');
const VERSION = 1;

export async function encryptBackup(json: string, passphrase: string): Promise<Uint8Array> {
  const salt = randomBytes(16);
  const key = await deriveKey(passphrase, salt);
  const header = new Uint8Array(MAGIC.length + 1 + 16);
  header.set(MAGIC, 0);
  header[MAGIC.length] = VERSION;
  header.set(salt, MAGIC.length + 1);
  const { iv, data } = await aesEncrypt(key, enc.encode(json), header);
  const out = new Uint8Array(header.length + iv.length + data.length);
  out.set(header, 0);
  out.set(iv, header.length);
  out.set(data, header.length + iv.length);
  return out;
}

export class BackupError extends Error {}

export async function decryptBackup(bytes: Uint8Array, passphrase: string): Promise<string> {
  const hlen = MAGIC.length + 1 + 16;
  if (bytes.length < hlen + 12 + 16) throw new BackupError('This file is too small to be a POCKET backup.');
  for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC[i]) throw new BackupError('This is not a POCKET backup file.');
  if (bytes[MAGIC.length] !== VERSION) throw new BackupError('This backup was made by a newer version of POCKET.');
  const header = bytes.slice(0, hlen);
  const salt = bytes.slice(MAGIC.length + 1, hlen);
  const iv = bytes.slice(hlen, hlen + 12);
  const data = bytes.slice(hlen + 12);
  const key = await deriveKey(passphrase, salt);
  try {
    return dec.decode(await aesDecrypt(key, iv, data, header));
  } catch {
    throw new BackupError('Wrong passphrase, or the file is damaged.');
  }
}

export const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const utf8 = { enc: (s: string) => enc.encode(s), dec: (b: Uint8Array) => dec.decode(b) };
