import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dismissToast, useApp } from '../data/store';
import { useFocusTrap, useIsMobile, usePresence } from '../lib/hooks';
import { Icon, type IconName } from './icons';
import { Button, IconButton, cx } from './primitives';

/* ── Back-navigation stack (Esc on desktop, hardware/gesture back on Android) ──
   Each open overlay pushes a history entry; Back pops the topmost overlay
   instead of leaving the screen. */

const stack: { id: number; close: () => void }[] = [];
let seq = 0;
/** One history entry represents "an overlay is open", however many are stacked. */
let entryPushed = false;
let ignorePop = 0;

function syncHistory() {
  if (stack.length > 0 && !entryPushed) {
    history.pushState({ overlay: true }, '');
    entryPushed = true;
  } else if (stack.length === 0 && entryPushed) {
    entryPushed = false;
    ignorePop++;
    history.back();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (ignorePop > 0) {
      ignorePop--;
      return;
    }
    if (!entryPushed) return; // a real navigation, not ours
    entryPushed = false;
    const top = stack.pop();
    top?.close();
    // More overlays underneath: keep one entry so the next Back closes them too.
    queueMicrotask(syncHistory);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stack.length) {
      e.preventDefault();
      const top = stack.pop();
      top?.close();
      queueMicrotask(syncHistory);
    }
  });
}

function useBackStack(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const id = ++seq;
    stack.push({ id, close: () => closeRef.current() });
    queueMicrotask(syncHistory);
    return () => {
      const i = stack.findIndex((x) => x.id === id);
      if (i >= 0) stack.splice(i, 1);
      queueMicrotask(syncHistory);
    };
  }, [open]);
}

/* ── Sheet: centred glass dialog on desktop, bottom sheet on mobile ── */

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  material = 'glass',
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  material?: 'glass' | 'elevated';
  labelledBy?: string;
}) {
  const mobile = useIsMobile();
  const { mounted, state } = usePresence(open, mobile ? 280 : 200);
  const panel = useRef<HTMLDivElement>(null);
  useBackStack(open, onClose);
  useFocusTrap(panel, open && mounted);

  // Drag-to-dismiss on mobile
  const drag = useRef<{ y: number; dy: number; t: number } | null>(null);
  const [dy, setDy] = useState(0);
  useEffect(() => {
    if (!open) setDy(0);
  }, [open]);

  useEffect(() => {
    if (!mounted) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mounted]);

  if (!mounted) return null;
  return createPortal(
    <div className={cx('overlay', mobile ? 'overlay-sheet' : 'overlay-dialog', `is-${state}`)}>
      <div className="scrim" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={typeof title === 'string' ? title : undefined}
        className={cx('sheet', `sheet-${size}`, material === 'elevated' ? 'mat-elevated' : 'mat-glass')}
        style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}
      >
        {mobile && (
          <div
            className="sheet-grabber"
            onPointerDown={(e) => {
              drag.current = { y: e.clientY, dy: 0, t: performance.now() };
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!drag.current) return;
              const d = Math.max(0, e.clientY - drag.current.y);
              drag.current.dy = d;
              setDy(d);
            }}
            onPointerUp={() => {
              const d = drag.current;
              drag.current = null;
              if (!d) return;
              const v = d.dy / (performance.now() - d.t);
              if (d.dy > 120 || v > 0.6) onClose();
              else setDy(0);
            }}
          >
            <span />
          </div>
        )}
        {title && (
          <div className="sheet-head">
            <h2 className="sheet-title" id={labelledBy}>
              {title}
            </h2>
            <IconButton icon="close" label="Close" size="sm" onClick={onClose} />
          </div>
        )}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ── Confirm dialog (promise-based) ── */

interface ConfirmOpts {
  title: string;
  body?: ReactNode;
  confirm?: string;
  danger?: boolean;
  cancel?: string | null;
}
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [open, setOpen] = useState(false);
  const ask = useCallback(
    (o: ConfirmOpts) =>
      new Promise<boolean>((resolve) => {
        setReq({ ...o, resolve });
        setOpen(true);
      }),
    [],
  );
  const done = (v: boolean) => {
    req?.resolve(v);
    setOpen(false);
  };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <Sheet
        open={open}
        onClose={() => done(false)}
        size="sm"
        material="elevated"
        title={req?.title}
        footer={
          <>
            {req?.cancel !== null && (
              <Button variant="ghost" onClick={() => done(false)}>
                {req?.cancel ?? 'Cancel'}
              </Button>
            )}
            <Button variant={req?.danger ? 'danger' : 'primary'} onClick={() => done(true)} data-autofocus>
              {req?.confirm ?? 'Confirm'}
            </Button>
          </>
        }
      >
        {req?.body && <div className="confirm-body">{req.body}</div>}
      </Sheet>
    </ConfirmCtx.Provider>
  );
}

/* ── Menu (dropdown + context menu) ── */

export interface MenuItem {
  label: string;
  icon?: IconName;
  onSelect: () => void;
  danger?: boolean;
  hint?: string;
  disabled?: boolean;
}

export function Menu({ anchor, items, onClose, align = 'end' }: { anchor: { x: number; y: number } | HTMLElement | null; items: (MenuItem | 'sep')[]; onClose: () => void; align?: 'start' | 'end' }) {
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, state } = usePresence(!!anchor, 150);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });
  const lastAnchor = useRef(anchor);
  if (anchor) lastAnchor.current = anchor;

  useLayoutEffect(() => {
    const a = lastAnchor.current;
    if (!a || !ref.current) return;
    const m = ref.current.getBoundingClientRect();
    let left: number;
    let top: number;
    if (a instanceof HTMLElement) {
      const r = a.getBoundingClientRect();
      left = align === 'end' ? r.right - m.width : r.left;
      top = r.bottom + 6;
      if (top + m.height > window.innerHeight - 8) top = r.top - m.height - 6;
    } else {
      left = a.x;
      top = a.y;
      if (top + m.height > window.innerHeight - 8) top = a.y - m.height;
    }
    left = Math.max(8, Math.min(left, window.innerWidth - m.width - 8));
    top = Math.max(8, top);
    setPos({ left, top });
  }, [mounted, anchor, align]);

  useEffect(() => {
    if (!anchor) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const els = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])') ?? [])];
        const i = els.indexOf(document.activeElement as HTMLElement);
        const n = e.key === 'ArrowDown' ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
        els[n]?.focus();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    setTimeout(() => ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus(), 20);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [anchor, onClose]);

  if (!mounted) return null;
  return createPortal(
    <div ref={ref} role="menu" className={cx('menu mat-glass', `is-${state}`)} style={pos}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="menu-sep" role="separator" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={cx('menu-item', it.danger && 'is-danger')}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.onSelect();
            }}
          >
            {it.icon && <Icon name={it.icon} size={16} />}
            <span>{it.label}</span>
            {it.hint && <span className="menu-hint">{it.hint}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

export function useMenu() {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | HTMLElement | null>(null);
  return {
    anchor,
    openAt: (e: React.MouseEvent) => {
      e.preventDefault();
      setAnchor({ x: e.clientX, y: e.clientY });
    },
    openFrom: (el: HTMLElement) => setAnchor(el),
    close: () => setAnchor(null),
  };
}

/* ── Toasts ── */

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return createPortal(
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast mat-glass">
          <span>{t.message}</span>
          {t.action && (
            <button
              className="toast-action"
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="toast-close" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Lightweight tooltip for icon-only controls on desktop. */
export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="tooltip-host" data-tip={label}>
      {children}
    </span>
  );
}
