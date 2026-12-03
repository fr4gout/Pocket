/**
 * Native storage: SQLite encrypted with SQLCipher, accessed through Rust commands
 * (src-tauri/src/vault.rs). Uses the global Tauri bridge so the web build has no
 * hard dependency on @tauri-apps/api.
 */
import type { Op, Repo, Settings, Snapshot, VaultStatus } from './repo';

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

declare global {
  interface Window {
    __TAURI_INTERNALS__?: { invoke: Invoke };
  }
}

/** tauri-plugin-biometric (Android) prompt. Rejects on cancel, failure or no fingerprint enrolled. */
const fingerprint = (title: string) =>
  invoke('plugin:biometric|authenticate', { reason: title, title, allowDeviceCredential: false, cancelTitle: 'Use PIN' });

export const isTauri = () => typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;

const invoke: Invoke = (cmd, args) => window.__TAURI_INTERNALS__!.invoke(cmd, args);

export class TauriRepo implements Repo {
  readonly platform = 'tauri' as const;

  status() {
    return invoke<VaultStatus>('vault_status');
  }
  create(pin: string | null) {
    return invoke<void>('vault_create', { pin });
  }
  unlock(pin: string | null) {
    return invoke<boolean>('vault_unlock', { pin });
  }
  async unlockBiometric(): Promise<boolean> {
    try {
      // Authentication gates release of the device-wrapped key.
      await fingerprint('Unlock POCKET');
      return await invoke<boolean>('vault_unlock_biometric');
    } catch {
      return false;
    }
  }
  lock() {
    return invoke<void>('vault_lock');
  }
  load() {
    return invoke<Snapshot>('vault_load');
  }
  commit(ops: Op[]) {
    return invoke<void>('vault_commit', { ops });
  }
  saveSettings(settings: Settings) {
    return invoke<void>('vault_save_settings', { settings });
  }
  replaceAll(snapshot: Snapshot) {
    return invoke<void>('vault_replace_all', { snapshot });
  }
  setPin(oldPin: string | null, newPin: string | null) {
    return invoke<boolean>('vault_set_pin', { oldPin, newPin });
  }
  async setBiometric(enabled: boolean) {
    // A real scan before turning it on proves a fingerprint is enrolled and working.
    if (enabled) await fingerprint('Turn on fingerprint unlock');
    return invoke<void>('vault_set_biometric', { enabled });
  }
  wipe() {
    return invoke<void>('vault_wipe');
  }
  async saveFile(name: string, bytes: Uint8Array, mime: string): Promise<boolean> {
    const ext = name.split('.').pop() ?? '';
    const path = await invoke<string | null>('plugin:dialog|save', {
      options: { defaultPath: name, filters: [{ name: mime, extensions: [ext] }] },
    });
    if (!path) return false;
    if (/Android/i.test(navigator.userAgent)) {
      // Android hands back a content:// URI from the system file picker.
      const { writeFile } = await import('@tauri-apps/plugin-fs');
      await writeFile(path, bytes);
    } else {
      await invoke('write_file', { path, bytes: Array.from(bytes) });
    }
    return true;
  }
}
