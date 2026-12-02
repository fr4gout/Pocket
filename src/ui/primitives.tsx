import {
  createContext,
  useContext,
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { formatMoney, parseMoney, toDecimalString, type Minor, type TxType } from '../engine';
import { useApp } from '../data/store';
import { useTween } from '../lib/hooks';
import { Icon, type IconName } from './icons';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

/* ── Button ── */

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, iconRight, loading, block, children, className, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cx('btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block', loading && 'is-loading', className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden /> : icon ? <Icon name={icon} size={size === 'sm' ? 15 : 17} /> : null}
      {children && <span className="btn-label">{children}</span>}
      {iconRight && !loading && <Icon name={iconRight} size={15} />}
    </button>
  );
});

export const IconButton = forwardRef<HTMLButtonElement, { icon: IconName; label: string; size?: 'sm' | 'md'; variant?: 'ghost' | 'secondary' } & ButtonHTMLAttributes<HTMLButtonElement>>(
  function IconButton({ icon, label, size = 'md', variant = 'ghost', className, ...rest }, ref) {
    return (
      <button ref={ref} className={cx('icon-btn', `icon-btn-${size}`, `icon-btn-${variant}`, className)} aria-label={label} title={label} {...rest}>
        <Icon name={icon} size={size === 'sm' ? 16 : 18} />
      </button>
    );
  },
);

/* ── Fields ── */

/** Links a Field's <label> to the control inside it without manual ids. */
const FieldCtx = createContext<{ id: string; describedBy?: string } | null>(null);
const useFieldCtx = () => useContext(FieldCtx);

export function Field({ label, error, hint, children, htmlFor, optional }: { label: string; error?: string; hint?: ReactNode; children: ReactNode; htmlFor?: string; optional?: boolean }) {
  const auto = 'f' + useId().replace(/:/g, '');
  const id = htmlFor ?? auto;
  const describedBy = error || hint ? `${id}-d` : undefined;
  return (
    <FieldCtx.Provider value={{ id, describedBy }}>
    <div className={cx('field', error && 'has-error')}>
      <label className="field-label" htmlFor={id} id={`${id}-l`}>
        {label}
        {optional && <span className="field-optional">Optional</span>}
      </label>
      {children}
      {error ? (
        <p className="field-error" role="alert" id={describedBy}>
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint" id={describedBy}>{hint}</p>
      ) : null}
    </div>
    </FieldCtx.Provider>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: IconName; invalid?: boolean }>(function TextInput(
  { icon, invalid, className, ...rest },
  ref,
) {
  const f = useFieldCtx();
  return (
    <div className={cx('input-wrap', icon && 'has-icon', invalid && 'is-invalid', className)}>
      {icon && <Icon name={icon} size={16} className="input-icon" />}
      <input ref={ref} className="input" aria-invalid={invalid || undefined} id={f?.id} aria-describedby={f?.describedBy} {...rest} />
    </div>
  );
});

/** Money input: keeps the user's text, emits minor units, formats on blur. */
export function MoneyInput({
  value,
  onChange,
  id,
  invalid,
  large,
  autoFocus,
  placeholder = '0',
  allowNegative,
}: {
  value: Minor | null;
  onChange: (v: Minor | null) => void;
  id?: string;
  invalid?: boolean;
  large?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  allowNegative?: boolean;
}) {
  const f = useFieldCtx();
  id = id ?? f?.id;
  const [text, setText] = useState(value == null ? '' : trimZeros(toDecimalString(value)));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      setText(value == null ? '' : trimZeros(toDecimalString(value)));
      last.current = value;
    }
  }, [value]);
  return (
    <div className={cx('input-wrap money', large && 'money-lg', invalid && 'is-invalid')}>
      <span className="money-symbol" aria-hidden>
        <Cur />
      </span>
      <input
        id={id}
        className="input num"
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={text}
        // Large amount: the field hugs its text so the ৳ sign sits right next to the number
        // (CSS field-sizing isn't available in every WebView).
        style={large ? { width: `${Math.max(1, (text || placeholder).length) * 0.62 + 0.6}em` } : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={f?.describedBy}
        aria-label={f ? undefined : 'Amount'}
        onChange={(e) => {
          const t = e.target.value.replace(allowNegative ? /[^\d.,\-]/g : /[^\d.,]/g, '');
          setText(t);
          const v = parseMoney(t);
          last.current = v;
          onChange(v);
        }}
        onBlur={() => {
          const v = parseMoney(text);
          if (v != null) setText(formatMoney(v, { symbol: false }));
        }}
        onFocus={(e) => {
          // Swap to the plain number and select it in the same tick, so whatever the user
          // types next replaces the old amount instead of being appended to it.
          const v = parseMoney(text);
          if (v != null) {
            const raw = trimZeros(toDecimalString(v));
            e.target.value = raw;
            setText(raw);
          }
          e.target.select();
        }}
      />
    </div>
  );
}
const trimZeros = (s: string) => s.replace(/\.00$/, '');

export function NativeSelect({ value, onChange, options, id, invalid, placeholder }: { value: string; onChange: (v: string) => void; options: { value: string; label: string; group?: string }[]; id?: string; invalid?: boolean; placeholder?: string }) {
 const f = useFieldCtx();
  const groups = [...new Set(options.map((o) => o.group ?? ''))];
  return (
    <div className={cx('input-wrap select', invalid && 'is-invalid')}>
      <select id={id ?? f?.id} aria-describedby={f?.describedBy} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {groups.map((g) =>
          g ? (
            <optgroup key={g} label={g}>
              {options.filter((o) => o.group === g).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          ) : (
            options.filter((o) => !o.group).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))
          ),
        )}
      </select>
      <Icon name="chevronDown" size={15} className="select-chevron" />
    </div>
  );
}

/* ── Segmented control with sliding indicator ── */

export function Segmented<T extends string>({ value, onChange, options, size = 'md', label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: IconName }[]; size?: 'sm' | 'md'; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-v="${value}"]`);
    if (el) setInd({ x: el.offsetLeft, w: el.offsetWidth });
  }, [value, options.length]);
  return (
    <div ref={ref} className={cx('segmented', `segmented-${size}`)} role="radiogroup" aria-label={label}>
      {ind && <span className="segmented-indicator" style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} />}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          data-v={o.value}
          className={cx('segmented-item', o.value === value && 'is-active')}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} size={15} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, id, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" id={id} aria-checked={checked} aria-label={label} disabled={disabled} className={cx('switch', checked && 'is-on')} onClick={() => onChange(!checked)}>
      <span className="switch-thumb" />
    </button>
  );
}

/* ── Money display ── */

export function useHidden() {
  return useApp((s) => s.settings.hideAmounts);
}

/**
 * The taka sign drawn as a vector glyph so it matches the Latin figures on every
 * platform (Windows, Android and fonts without Bengali coverage render ৳ inconsistently).
 */
export function Cur() {
  return (
    <svg className="cur" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4.6 6.9c0-1.9 2.6-2.4 3.7-.7v9.6c0 3 2.1 4.7 4.8 4.7 2.9 0 5.1-2 5.1-4.9 0-1.7-.9-2.9-2.2-3.4M4.4 10.6h9.8" />
    </svg>
  );
}

/** Replace the ৳ character in a formatted amount with the vector glyph. */
export function withCur(text: string): ReactNode {
  const i = text.indexOf('৳');
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <Cur />
      <span className="sr-only">taka </span>
      {text.slice(i + 1)}
    </>
  );
}

export function Money({ value, plus, compact, className, decimals, animate }: { value: Minor; plus?: boolean; compact?: boolean; className?: string; decimals?: 'auto' | 'always' | 'never'; animate?: boolean }) {
  const hidden = useHidden();
  const tweened = useTween(value);
  const v = animate ? tweened : value;
  if (hidden) return <span className={cx('num money-hidden', className)} aria-label="Hidden amount">৳ ••••</span>;
  return <span className={cx('num', className)}>{withCur(formatMoney(v, { plus, compact, decimals }))}</span>;
}

const GLYPH: Record<TxType, string> = { income: '+', expense: '−', transfer: '↔', refund: '+' };

/** "+ ৳5,000", "− ৳1,500", "↔ ৳2,000" — direction carried by glyph and weight, not color. */
export function TxAmount({ type, amount, className }: { type: TxType; amount: Minor; className?: string }) {
  const hidden = useHidden();
  return (
    <span className={cx('num tx-amount', `tx-${type}`, className)}>
      <span className="tx-glyph" aria-hidden>
        {GLYPH[type]}
      </span>
      <span className="sr-only">{type === 'expense' ? 'minus' : type === 'transfer' ? 'transfer' : 'plus'}</span>
      {hidden ? '৳ ••••' : withCur(formatMoney(amount))}
    </span>
  );
}

/* ── Progress ── */

export function Progress({ value, state = 'ok', label, thin, color }: { value: number; state?: 'ok' | 'near' | 'over' | 'good'; label?: string; thin?: boolean; color?: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <div
      className={cx('progress', `progress-${state}`, thin && 'progress-thin')}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-label={label}
    >
      <span className="progress-fill" style={{ transform: `scaleX(${pct})`, ...(color && state === 'ok' ? { background: color } : {}) }} />
      {value > 1 && <span className="progress-over" style={{ width: `${Math.min(100, (value - 1) * 100)}%` }} />}
    </div>
  );
}

/* ── Layout bits ── */

export function Card({ children, className, pad = true, as: As = 'section', ...rest }: { children: ReactNode; className?: string; pad?: boolean; as?: any } & Record<string, any>) {
  return (
    <As className={cx('card mat-solid', pad && 'card-pad', className)} {...rest}>
      {children}
    </As>
  );
}

export function SectionHead({ title, action, sub }: { title: string; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="section-head">
      <div>
        <h2 className="section-title">{title}</h2>
        {sub && <p className="section-sub">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, sub, actions, back }: { title: string; sub?: ReactNode; actions?: ReactNode; back?: () => void }) {
  return (
    <header className="page-header">
      <div className="page-header-main">
        {back && <IconButton icon="chevronLeft" label="Back" onClick={back} className="page-back" />}
        <div>
          <h1 className="page-title">{title}</h1>
          {sub && <p className="page-sub">{sub}</p>}
        </div>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Empty({ icon, title, body, action, watermark }: { icon: IconName; title: string; body?: string; action?: ReactNode; watermark?: boolean }) {
  return (
    <div className={cx('empty', watermark && 'empty-wm tex-grain')}>
      {watermark && (
        <span className="empty-watermark" aria-hidden>
          POCKET
        </span>
      )}
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <h3 className="empty-title">{title}</h3>
      {body && <p className="empty-body">{body}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Skeleton({ w = '100%', h = 14, r }: { w?: number | string; h?: number; r?: number }) {
  return <span className="skeleton" style={{ width: w, height: h, borderRadius: r }} />;
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'strong' | 'outline' | 'pos' | 'neg' | 'warn' | 'info' }) {
  return <span className={cx('badge', `badge-${tone}`)}>{children}</span>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function useFieldId(prefix: string) {
  return `${prefix}-${useId().replace(/:/g, '')}`;
}

/** Category/account glyph tile. */
export function Glyph({ icon, size = 'md', filled, color }: { icon: IconName; size?: 'sm' | 'md' | 'lg'; filled?: boolean; color?: string }) {
  return (
    <span className={cx('glyph', `glyph-${size}`, filled && 'glyph-filled', color && 'glyph-tint')} style={color ? ({ '--g': color } as React.CSSProperties) : undefined}>
      <Icon name={icon} size={size === 'sm' ? 14 : size === 'lg' ? 20 : 16} />
    </span>
  );
}

export function Stat({ label, value, sub, glyph, tone }: { label: string; value: ReactNode; sub?: ReactNode; glyph?: string; tone?: 'pos' | 'neg' | 'accent' | 'xfer' }) {
  return (
    <div className={cx('stat', tone && `stat-${tone}`)}>
      <span className="stat-label">
        {glyph && (
          <span className="stat-glyph" aria-hidden>
            {glyph}
          </span>
        )}
        {label}
      </span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}
