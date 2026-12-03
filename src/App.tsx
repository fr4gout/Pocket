import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { boot, getState, lockNow, toast, useApp } from './data/store';
import { checkForUpdate } from './lib/update';
import { goBack } from './lib/back';
import { isTauri } from './data/tauriRepo';
import { useMedia, useRoute } from './lib/hooks';
import { Symbol } from './ui/brand';
import { ConfirmProvider, Toasts } from './ui/overlay';
import { Button, Empty } from './ui/primitives';
import { About } from './screens/About';
import { Accounts } from './screens/Accounts';
import { Bills } from './screens/Bills';
import { Budgets } from './screens/Budgets';
import { Categories } from './screens/Categories';
import { BackupScreen, CsvScreen } from './screens/Data';
import { Goals } from './screens/Goals';
import { LockScreen, Onboarding } from './screens/Onboarding';
import { Overview } from './screens/Overview';
import { BalanceCheck } from './screens/Check';
import { Plan } from './screens/Plan';
import { Insights, Reports } from './screens/Reports';
import { More, Security, Settings } from './screens/Settings';
import { Shell } from './screens/Shell';
import { TxDetailSheet, Transactions } from './screens/Transactions';
import { TxFormSheet } from './screens/TxForm';

/** Decide whether this device should get full glass. */
function lowPowerDevice(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const android = /Android/i.test(navigator.userAgent);
  return android && ((nav.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4);
}

function useAppearance() {
  const settings = useApp((s) => s.settings);
  const phase = useApp((s) => s.phase);
  const prefersLight = useMedia('(prefers-color-scheme: light)');
  useEffect(() => {
    const root = document.documentElement;
    const theme = phase === 'ready' ? (settings.theme === 'system' ? (prefersLight ? 'light' : 'dark') : settings.theme) : 'dark';
    root.dataset.theme = theme;
    root.dataset.effects = settings.effects === 'reduced' || (settings.effects === 'auto' && lowPowerDevice()) ? 'reduced' : 'full';
    root.dataset.motion = settings.motion === 'reduced' ? 'reduced' : 'system';
    root.dataset.palette = settings.palette ?? 'mono';
    // Touch devices (phones, tablets, emulators): native-feeling scrolling without scrollbars.
    // Primary pointer only: a touchscreen laptop with a mouse keeps its scrollbars.
    root.dataset.touch = window.matchMedia('(pointer: coarse)').matches ? 'true' : 'false';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#FAFAFA' : '#050505');
  }, [settings.theme, settings.effects, settings.motion, settings.palette, prefersLight, phase]);
}

/**
 * On-screen keyboard: expose its height as --kb so screens can keep their buttons above it.
 * Works in Android WebView, which shrinks the visual viewport but not the layout.
 */
function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`);
      if (kb > 80) {
        const el = document.activeElement as HTMLElement | null;
        if (el && /INPUT|TEXTAREA|SELECT/.test(el.tagName)) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
}

/** Lock after the app has been in the background for `lockAfter` minutes. */
function useAutoLock() {
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      const s = getState();
      if (s.phase !== 'ready' || !s.vault?.pinProtected) return;
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        if (s.settings.lockAfter === 0) void lockNow();
      } else if (hiddenAt && Date.now() - hiddenAt >= s.settings.lockAfter * 60_000) {
        void lockNow();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
}

function Routes() {
  const [path] = useRoute();
  const top = path.split('/')[1];
  switch (top) {
    case 'overview':
      return <Overview />;
    case 'plan':
      return <Plan />;
    case 'transactions':
      return <Transactions />;
    case 'accounts':
      return <Accounts />;
    case 'check':
      return <BalanceCheck />;
    case 'budgets':
      return <Budgets />;
    case 'bills':
      return <Bills />;
    case 'goals':
      return <Goals />;
    case 'reports':
      return <Reports />;
    case 'insights':
      return <Insights />;
    case 'categories':
      return <Categories />;
    case 'csv':
      return <CsvScreen />;
    case 'backup':
      return <BackupScreen />;
    case 'settings':
      return <Settings />;
    case 'security':
      return <Security />;
    case 'more':
      return <More />;
    case 'about':
      return <About />;
    default:
      return (
        <div className="page">
          <Empty icon="search" title="Page not found" action={<Button onClick={() => (window.location.hash = '/overview')}>Go to overview</Button>} />
        </div>
      );
  }
}

export function App() {
  const phase = useApp((s) => s.phase);
  const error = useApp((s) => s.error);
  useAppearance();
  useAutoLock();
  useKeyboardInset();
  useBackNavigation();
  useFullscreenKey();
  // One quiet update check per launch, once unlocked; offline or rate-limited just means no toast.
  const ready = phase === 'ready';
  useEffect(() => {
    if (!ready) return;
    checkForUpdate()
      .then((u) => u && toast(`POCKET ${u.version} is available`, { label: 'Update', run: () => void u.install() }))
      .catch(() => {});
  }, [ready]);
  useEffect(() => {
    (async () => {
      const { selftestEnabled, runStorageSelftest, tour } = await import('./selftest');
      if (await selftestEnabled()) {
        const { repo } = await import('./data/store');
        await runStorageSelftest(repo);
        await boot();
        void tour();
        return;
      }
      await boot();
    })();
  }, []);

  if (phase === 'boot') {
    return (
      <div className="splash">
        <Symbol size={40} />
      </div>
    );
  }
  if (phase === 'error') {
    return (
      <div className="splash">
        <Empty icon="shield" title="POCKET couldn't open its data" body={error} action={<Button onClick={() => location.reload()}>Try again</Button>} />
      </div>
    );
  }
  return (
    <ConfirmProvider>
      <UnlockReveal phase={phase} />
      {phase === 'welcome' && <Onboarding />}
      {phase === 'locked' && <LockScreen />}
      {phase === 'ready' && (
        <>
          <Shell>
            <Routes />
          </Shell>
          <TxFormSheet />
          <TxDetailSheet />
        </>
      )}
      <Toasts />
    </ConfirmProvider>
  );
}

/**
 * Unlock dissolve: when the vault opens, a frozen copy of the lock screen stays on top; its keys and
 * text fade away, the bead blooms, and the screen fades and grows away from the PIN while the app
 * floats up underneath. Opacity/transform only, so it stays smooth while the app mounts.
 */
function UnlockReveal({ phase }: { phase: string }) {
  const prev = useRef(phase);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (prev.current === 'locked' && phase === 'ready') {
      setOpen(true);
      navigator.vibrate?.(18);
    }
    prev.current = phase;
  }, [phase]);
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.querySelector('.pin-dots')?.getBoundingClientRect();
    const x = r ? r.left + r.width / 2 : innerWidth / 2;
    const y = r ? r.top + r.height / 2 : innerHeight / 2;
    ref.current.style.setProperty('--x', `${x}px`);
    ref.current.style.setProperty('--y', `${y}px`);
    document.documentElement.classList.add('is-unlocking');
    const t = setTimeout(() => {
      setOpen(false);
      document.documentElement.classList.remove('is-unlocking');
    }, 1400);
    return () => clearTimeout(t);
  }, [open]);
  if (!open) return null;
  return (
    <div ref={ref} className="unlock-reveal" aria-hidden>
      <div className="unlock-layer">
        <LockScreen opening />
      </div>
    </div>
  );
}

/** Back on every platform: Android back button/gesture, mouse back button, Alt+←. */
function useBackNavigation() {
  useEffect(() => {
    const back = () => {
      const path = location.hash.replace(/^#/, '') || '/overview';
      const ready = getState().phase === 'ready';
      return ready ? goBack(path, matchMedia('(max-width: 760px)').matches) : false;
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button !== 3) return; // mouse "back" side button
      e.preventDefault();
      back();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener('mouseup', onMouse);
    window.addEventListener('keydown', onKey);

    // Android: take over the system back so it never silently closes the app.
    let listener: { unregister: () => Promise<void> } | undefined;
    let armedAt = 0;
    if (isTauri() && /Android/i.test(navigator.userAgent)) {
      void import('@tauri-apps/api/app').then(async ({ onBackButtonPress, exit }) => {
        listener = await onBackButtonPress(() => {
          if (back()) return;
          if (Date.now() - armedAt < 2000) void exit(0);
          else {
            armedAt = Date.now();
            toast('Press back again to close POCKET');
          }
        });
      });
    }
    return () => {
      window.removeEventListener('mouseup', onMouse);
      window.removeEventListener('keydown', onKey);
      void listener?.unregister();
    };
  }, []);
}

/** F11 toggles true full screen in the desktop app (WebView2 doesn't do it by itself). */
function useFullscreenKey() {
  useEffect(() => {
    if (!isTauri() || /Android/i.test(navigator.userAgent)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F11') return;
      e.preventDefault();
      void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
        const w = getCurrentWindow();
        await w.setFullscreen(!(await w.isFullscreen()));
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
