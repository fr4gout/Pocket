/**
 * App updates from GitHub Releases.
 *  - Windows: signed in-place update (tauri-plugin-updater reads latest.json), then restart.
 *  - Android: opens the newer APK; installing it over the old one keeps your data.
 */
import { getVersion } from '@tauri-apps/api/app';
import { isTauri } from '../data/tauriRepo';
import pkg from '../../package.json';

const REPO = 'fr4gout/Pocket';

export interface AppUpdate {
  version: string;
  /** What changed (from CHANGELOG.md via the release), plain markdown bullets. */
  notes?: string;
  install: () => Promise<void>;
}

/** True when version `a` is newer than `b` (numeric x.y.z compare). */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

export const appVersion = () => (isTauri() ? getVersion() : Promise.resolve(pkg.version));

export async function checkForUpdate(): Promise<AppUpdate | null> {
  if (!isTauri()) return null;
  if (/Android/i.test(navigator.userAgent)) {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const rel: { tag_name: string; body?: string; assets: { name: string; browser_download_url: string }[] } = await r.json();
    const latest = rel.tag_name.replace(/^v/, '');
    const apk = rel.assets.find((a) => a.name.endsWith('.apk'));
    if (!apk || !isNewer(latest, await getVersion())) return null;
    return {
      version: latest,
      notes: releaseNotes(rel.body),
      install: async () => {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(apk.browser_download_url);
      },
    };
  }
  const { check } = await import('@tauri-apps/plugin-updater');
  const u = await check();
  if (!u) return null;
  return {
    version: u.version,
    notes: releaseNotes(u.body),
    install: async () => {
      await u.downloadAndInstall();
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    },
  };
}

/** The "what's new" part of a release body: everything before the download table. */
export function releaseNotes(body?: string): string | undefined {
  const text = (body ?? '').split(/^## Download/m)[0].trim();
  return text && !/^See the release page/.test(text) ? text : undefined;
}
