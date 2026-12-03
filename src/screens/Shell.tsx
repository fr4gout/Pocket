import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { fmtCycle, formatMoney, sortTx } from '../engine';
import { lockNow, updateSettings, useApp } from '../data/store';
import { getUI, openTxForm, setUI, showTx, usePeriod, useUI } from '../data/ui';
import { navigate, useFocusTrap, useHotkey, useIsMobile, usePresence, useRoute } from '../lib/hooks';
import { Lockup, Symbol } from '../ui/brand';
import { Icon, type IconName } from '../ui/icons';
import { goBack } from '../lib/back';
import { IconButton, Kbd, cx, withCur } from '../ui/primitives';
import { txTitle } from './Transactions';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  key?: string;
}

export const NAV: NavItem[] = [
  { path: '/overview', label: 'Overview', icon: 'overview', key: '1' },
  { path: '/plan', label: 'Monthly plan', icon: 'plan', key: '2' },
  { path: '/transactions', label: 'Transactions', icon: 'list', key: '3' },
  { path: '/accounts', label: 'Accounts', icon: 'wallet', key: '4' },
  { path: '/check', label: 'Balance check', icon: 'scale', key: '9' },
  { path: '/budgets', label: 'Budgets', icon: 'gauge', key: '5' },
  { path: '/bills', label: 'Bills & debts', icon: 'calendar', key: '6' },
  { path: '/goals', label: 'Savings goals', icon: 'target', key: '7' },
  { path: '/reports', label: 'Reports', icon: 'chart', key: '8' },
];

export const NAV_SECONDARY: NavItem[] = [
  { path: '/categories', label: 'Categories', icon: 'tag' },
  { path: '/csv', label: 'Import & export', icon: 'swap' },
  { path: '/backup', label: 'Backup & restore', icon: 'archive' },
  { path: '/security', label: 'Privacy & security', icon: 'shield' },
  { path: '/settings', label: 'Settings', icon: 'gear' },
  { path: '/about', label: 'About', icon: 'info' },
];

const MOBILE_TABS: (NavItem | 'add')[] = [
  { path: '/overview', label: 'Home', icon: 'home' },
  { path: '/transactions', label: 'Activity', icon: 'activity' },
  'add',
  { path: '/insights', label: 'Insights', icon: 'insights' },
  { path: '/more', label: 'More', icon: 'menu' },
];

const isActive = (current: string, path: string) => current === path || current.startsWith(path + '/');

export function PeriodSwitch({ compact }: { compact?: boolean }) {
  const { range, shift, reset, isCurrent } = usePeriod();
  return (
    <div className={cx('period', compact && 'period-compact')}>
      <IconButton icon="chevronLeft" label="Previous period" size="sm" onClick={() => shift(-1)} />
      <button className="period-label" onClick={reset} title={isCurrent ? 'Current period' : 'Back to current period'}>
        {fmtCycle(range)}
        {!isCurrent && <span className="period-dot" aria-hidden />}
      </button>
      <IconButton icon="chevronRight" label="Next period" size="sm" onClick={() => shift(1)} />
    </div>
  );
}

function Sidebar({ path, compact }: { path: string; compact: boolean }) {
  const settings = useApp((s) => s.settings);
  const vault = useApp((s) => s.vault);
  const indicator = useRef<HTMLSpanElement>(null);
  const navRef = useRef<HTMLElement>(null);
  // Compact rail: one floating label that glides to whichever icon is hovered/focused.
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const place = () => {
      const el = navRef.current?.querySelector<HTMLElement>('.nav-item.is-active');
      if (!indicator.current) return;
      if (el) {
        indicator.current.style.opacity = '1';
        indicator.current.style.transform = `translateY(${el.offsetTop}px)`;
        indicator.current.style.height = `${el.offsetHeight}px`;
      } else indicator.current.style.opacity = '0';
    };
    place();
    // Item heights animate when switching compact/expanded: follow them, then settle.
    const nav = navRef.current;
    nav?.addEventListener('transitionend', place);
    const t = setTimeout(place, 340);
    return () => {
      nav?.removeEventListener('transitionend', place);
      clearTimeout(t);
    };
  }, [path, compact]);
  useEffect(() => setTip(null), [compact, path]);

  const toggle = () => updateSettings({ sidebar: compact ? 'expanded' : 'compact' });
  useHotkey('mod+b', toggle);
  // Hover/focus handlers that feed the rail tooltip (no-ops when expanded).
  // Hiding waits a beat, so moving between icons glides the same label instead of blinking.
  const show = (label: string, el: HTMLElement) => {
    clearTimeout(hideTimer.current);
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2 });
  };
  const hide = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setTip(null), 90);
  };
  const tipFor = (label: string) =>
    compact
      ? {
          onPointerEnter: (e: React.PointerEvent<HTMLElement>) => show(label, e.currentTarget),
          onFocus: (e: React.FocusEvent<HTMLElement>) => show(label, e.currentTarget),
          onPointerLeave: hide,
          onBlur: hide,
          'aria-label': label,
        }
      : {};

  const item = (n: NavItem, sm?: boolean) => (
    <a key={n.path} href={'#' + n.path} className={cx('nav-item', sm && 'nav-item-sm', isActive(path, n.path) && 'is-active')} aria-current={isActive(path, n.path) ? 'page' : undefined} {...tipFor(n.label)}>
      <Icon name={n.icon} size={sm ? 16 : 17} />
      <span className="nav-label">{n.label}</span>
    </a>
  );

  return (
    <aside className={cx('sidebar', compact && 'is-compact')}>
      <div className="sidebar-brand">
        <Lockup size={26} />
      </div>
      <button className="sidebar-search" onClick={() => setUI({ palette: true })} {...tipFor('Search  ·  Ctrl K')}>
        <Icon name="search" size={15} />
        <span className="nav-label">Search or jump to…</span>
        <Kbd>Ctrl K</Kbd>
      </button>
      <nav ref={navRef} className="nav" aria-label="Main" onScroll={() => setTip(null)}>
        <span ref={indicator} className="nav-indicator" aria-hidden />
        {NAV.map((n) => item(n))}
        <div className="nav-sep" />
        {NAV_SECONDARY.map((n) => item(n, true))}
      </nav>
      <div className="sidebar-foot">
        <button className="btn btn-primary btn-md btn-block sidebar-new" onClick={() => openTxForm()} {...tipFor('New transaction  ·  N')}>
          <Icon name="plus" size={16} />
          <span className="btn-label nav-label">New transaction</span>
          <Kbd>N</Kbd>
        </button>
        <div className="sidebar-tools">
          <IconButton
            icon={settings.theme === 'light' ? 'moon' : 'sun'}
            label={settings.theme === 'light' ? 'Dark appearance' : 'Light appearance'}
            size="sm"
            onClick={() => updateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' })}
          />
          <IconButton icon={settings.hideAmounts ? 'eyeOff' : 'eye'} label={settings.hideAmounts ? 'Show amounts' : 'Hide amounts'} size="sm" onClick={() => updateSettings({ hideAmounts: !settings.hideAmounts })} />
          {vault?.pinProtected && <IconButton icon="lock" label="Lock now" size="sm" onClick={() => lockNow()} />}
          <IconButton icon="sidebar" label={compact ? 'Expand sidebar (Ctrl B)' : 'Collapse sidebar (Ctrl B)'} size="sm" className="sidebar-toggle" onClick={toggle} />
        </div>
      </div>
      {compact &&
        tip &&
        createPortal(
          <div className="rail-tip" style={{ top: tip.top }} role="tooltip">
            {tip.label}
          </div>,
          document.body,
        )}
    </aside>
  );
}

function tabActive(path: string, t: NavItem) {
  return (
    isActive(path, t.path) ||
    (t.path === '/insights' && (isActive(path, '/reports') || isActive(path, '/plan') || isActive(path, '/budgets'))) ||
    (t.path === '/more' && [...NAV_SECONDARY, ...NAV.slice(3)].some((n) => isActive(path, n.path) && !['/budgets', '/plan', '/reports'].includes(n.path)))
  );
}

function TabBar({ path }: { path: string }) {
  const idx = MOBILE_TABS.findIndex((t) => t !== 'add' && tabActive(path, t));
  return (
    <nav className="tabbar mat-glass" aria-label="Main">
      {/* Liquid indicator: a fast spring pill plus a slower glow trailing it, so moving between
          tabs reads as one connected motion. Transform only, so it stays on the compositor. */}
      <span className="tab-track" aria-hidden style={{ '--idx': Math.max(0, idx), opacity: idx < 0 ? 0 : 1 } as React.CSSProperties}>
        <span className="tab-trail" />
        <span className="tab-ind" />
      </span>
      {MOBILE_TABS.map((t) =>
        t === 'add' ? (
          <button key="add" className="tab-add" aria-label="Add transaction" onClick={() => openTxForm()}>
            <Icon name="plus" size={22} strokeWidth={2} />
          </button>
        ) : (
          <a key={t.path} href={'#' + t.path} className={cx('tab', tabActive(path, t) && 'is-active')} aria-current={tabActive(path, t) ? 'page' : undefined}>
            <Icon name={t.icon} size={21} />
            <span>{t.label}</span>
          </a>
        ),
      )}
    </nav>
  );
}

/** Screens whose numbers depend on the selected month; elsewhere the month switcher is just noise. */
const PERIOD_PAGES = new Set(['overview', 'plan', 'transactions', 'accounts', 'budgets', 'reports', 'insights']);

function MobileTop({ path }: { path: string }) {
  const settings = useApp((s) => s.settings);
  // Sub-pages get a back arrow where the logo sits; tab roots keep the logo.
  const sub = !['/overview', '/transactions', '/insights', '/more'].includes(path);
  return (
    <header className="mtop mat-subtle">
      <span className="mtop-brand">
        {sub ? <IconButton icon="chevronLeft" label="Back" onClick={() => goBack(path, true)} /> : <Symbol size={24} />}
      </span>
      {PERIOD_PAGES.has(path.split('/')[1]) ? <PeriodSwitch compact /> : <span />}
      <IconButton icon={settings.hideAmounts ? 'eyeOff' : 'eye'} label={settings.hideAmounts ? 'Show amounts' : 'Hide amounts'} onClick={() => updateSettings({ hideAmounts: !settings.hideAmounts })} />
    </header>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [path] = useRoute();
  const mobile = useIsMobile();
  const settings = useApp((s) => s.settings);

  useHotkey('mod+k', () => setUI({ palette: !getUI().palette }));
  useHotkey('n', () => openTxForm());
  useHotkey('mod+n', () => openTxForm());
  useHotkey('mod+l', () => lockNow());
  useHotkey('mod+shift+h', () => updateSettings({ hideAmounts: !settings.hideAmounts }));
  for (const n of NAV) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useHotkey(`mod+${n.key}`, () => navigate(n.path));
  }

  // Page transition: key the content by top-level route
  const top = '/' + (path.split('/')[1] ?? '');

  return (
    <div className={cx('shell', mobile ? 'shell-mobile' : 'shell-desktop', !mobile && settings.sidebar === 'compact' && 'is-compact')}>
      {!mobile && <Sidebar path={path} compact={settings.sidebar === 'compact'} />}
      {mobile && <MobileTop path={path} />}
      <main className="content ambient" id="main">
        <div key={top} className="page-enter">
          {children}
        </div>
      </main>
      {mobile && <TabBar path={path} />}
      <CommandPalette />
    </div>
  );
}


/* ── Command palette ── */

function CommandPalette() {
  const open = useUI((s) => s.palette);
  const ledger = useApp((s) => s.ledger);
  const settings = useApp((s) => s.settings);
  const { mounted, state } = usePresence(open, 160);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  useFocusTrap(panel, open && mounted);
  const close = () => setUI({ palette: false });

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
    }
  }, [open]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    type R = { id: string; label: string; hint?: string; icon: IconName; run: () => void; group: string };
    const actions: R[] = [
      { id: 'new', label: 'New transaction', icon: 'plus', hint: 'N', group: 'Actions', run: () => openTxForm() },
      { id: 'new-income', label: 'Record income', icon: 'arrowDown', group: 'Actions', run: () => openTxForm({ type: 'income' }) },
      { id: 'new-transfer', label: 'Transfer between accounts', icon: 'swap', group: 'Actions', run: () => openTxForm({ type: 'transfer' }) },
      { id: 'theme', label: settings.theme === 'light' ? 'Switch to dark appearance' : 'Switch to light appearance', icon: settings.theme === 'light' ? 'moon' : 'sun', group: 'Actions', run: () => updateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' }) },
      { id: 'hide', label: settings.hideAmounts ? 'Show amounts' : 'Hide amounts', icon: 'eyeOff', hint: 'Ctrl ⇧ H', group: 'Actions', run: () => updateSettings({ hideAmounts: !settings.hideAmounts }) },
      { id: 'export', label: 'Export transactions to CSV', icon: 'download', group: 'Actions', run: () => navigate('/csv') },
      { id: 'backup', label: 'Create encrypted backup', icon: 'archive', group: 'Actions', run: () => navigate('/backup') },
    ];
    const pages: R[] = [...NAV, ...NAV_SECONDARY].map((n) => ({ id: n.path, label: n.label, icon: n.icon, group: 'Go to', hint: n.key ? `Ctrl ${n.key}` : undefined, run: () => navigate(n.path) }));
    const accounts: R[] = ledger.accounts.map((a) => ({ id: 'a' + a.id, label: a.name, icon: 'wallet', group: 'Accounts', run: () => navigate('/accounts/' + a.id) }));
    let txs: R[] = [];
    if (s.length >= 2) {
      txs = sortTx(ledger.transactions)
        .filter((t) => `${t.description} ${t.merchant ?? ''}`.toLowerCase().includes(s))
        .slice(0, 6)
        .map((t) => ({ id: 't' + t.id, label: txTitle(t, ledger), hint: formatMoney(t.amount), icon: 'list', group: 'Transactions', run: () => showTx(t.id) }));
    }
    const all = [...actions, ...pages, ...accounts];
    const match = s ? all.filter((r) => r.label.toLowerCase().includes(s)) : [...actions.slice(0, 3), ...pages];
    return [...match, ...txs];
  }, [q, ledger, settings.theme, settings.hideAmounts]);

  if (!mounted) return null;
  let lastGroup = '';
  return createPortal(
    <div className={cx('overlay overlay-palette', `is-${state}`)}>
      <div className="scrim" onClick={close} />
      <div ref={panel} className="palette mat-elevated" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input">
          <Icon name="search" size={17} />
          <input
            data-autofocus
            value={q}
            placeholder="Type a command, page, account or transaction…"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const r = results[sel];
                if (r) {
                  close();
                  r.run();
                }
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
            aria-activedescendant={results[sel] ? 'pal-' + results[sel].id : undefined}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="palette-list" id="palette-list" role="listbox">
          {results.length === 0 && <p className="palette-empty">No results for “{q}”</p>}
          {results.map((r, i) => {
            const head = r.group !== lastGroup ? r.group : null;
            lastGroup = r.group;
            return (
              <div key={r.id}>
                {head && <div className="palette-group">{head}</div>}
                <button
                  id={'pal-' + r.id}
                  role="option"
                  aria-selected={i === sel}
                  className={cx('palette-item', i === sel && 'is-active')}
                  onMouseMove={() => setSel(i)}
                  onClick={() => {
                    close();
                    r.run();
                  }}
                >
                  <Icon name={r.icon} size={16} />
                  <span>{r.label}</span>
                  {r.hint && <span className="palette-hint num">{withCur(r.hint)}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
