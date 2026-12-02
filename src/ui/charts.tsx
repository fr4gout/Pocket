/**
 * Monochrome SVG charts. Series are distinguished by brightness, dash and pattern —
 * never by hue. Reveal animations run once on mount (clip-path), never loop.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatMoney, fmtDate, fromISO, type Minor } from '../engine';
import { useHidden, withCur } from './primitives';

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    let raf = 0;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setW((prev) => (prev === w ? prev : w)));
    });
    ro.observe(ref.current);
    setW(ref.current.clientWidth);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);
  return [ref, w];
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / exp;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * exp;
}

function niceMin(v: number): number {
  if (v >= 0) return 0;
  return -niceMax(-v);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function useReveal(deps: unknown[]) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(false);
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setOn(true)));
    return () => cancelAnimationFrame(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return on;
}

export interface LineSeries {
  name: string;
  points: { date: string; value: Minor }[];
  style: 'primary' | 'secondary' | 'dashed' | 'accent' | 'neg' | 'pos';
  area?: boolean;
}

/** Line/area chart with crosshair tooltip. All series share the x domain of the first. */
export function LineChart({ series, height = 220, label, xFormat = 'day' }: { series: LineSeries[]; height?: number; label: string; xFormat?: 'day' | 'dom' }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const hidden = useHidden();
  const gid = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 8, r: 8, t: 14, b: 26 };
  const n = Math.max(...series.map((s) => s.points.length), 1);
  const all = series.flatMap((s) => s.points.map((p) => p.value));
  const max = niceMax(Math.max(0, ...all) * 1.08);
  const min = niceMin(Math.min(0, ...all) * 1.08);
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + ih - ((v - min) / (max - min || 1)) * ih;
  const revealed = useReveal([series.map((s) => s.points.length).join(','), width > 0]);
  const areaStyle = series.find((s) => s.area)?.style ?? 'primary';
  const areaColor = areaStyle === 'accent' ? 'var(--accent)' : areaStyle === 'neg' ? 'var(--neg)' : areaStyle === 'pos' ? 'var(--pos)' : 'var(--chart-1)';

  const paths = useMemo(
    () =>
      series.map((s) => {
        if (!s.points.length) return { line: '', area: '' };
        const pts = s.points.map((p, i) => [x(i), y(p.value)] as const);
        // Monotone cubic smoothing (Fritsch–Carlson) keeps the curve honest: no overshoot.
        const line = monotone(pts);
        const area = `${line}L${pts[pts.length - 1][0]},${y(Math.max(min, 0))}L${pts[0][0]},${y(Math.max(min, 0))}Z`;
        return { line, area };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, width, height, max, min],
  );

  const ticks = [min, (min + max) / 2, max].filter((v, i, a) => a.indexOf(v) === i);
  const base = series[0]?.points ?? [];
  const labelIdx = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1] : [0];

  const onMove = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left - pad.l;
    const i = Math.round((px / (iw || 1)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const fmtX = (d: string) => (xFormat === 'dom' ? String(fromISO(d).getDate()) : fmtDate(d));

  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <linearGradient id={`g${gid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={areaColor} stopOpacity="0.28" />
              <stop offset="1" stopColor={areaColor} stopOpacity="0" />
            </linearGradient>
            <clipPath id={`c${gid}`}>
              <rect x="0" y="0" height={height} width={revealed ? width : 0} className="chart-reveal" />
            </clipPath>
          </defs>
          {ticks.map((t) => (
            <line key={t} x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'chart-zero' : 'chart-grid'} />
          ))}
          <g clipPath={`url(#c${gid})`}>
            {series.map((s, i) => (
              <g key={s.name}>
                {s.area && <path d={paths[i].area} fill={`url(#g${gid})`} />}
                <path d={paths[i].line} className={`chart-line chart-line-${s.style}`} />
              </g>
            ))}
          </g>
          {labelIdx.map((i) =>
            base[i] ? (
              <text key={i} x={x(i)} y={height - 8} className="chart-axis" textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
                {fmtX(base[i].date)}
              </text>
            ) : null,
          )}
          {hover != null && (
            <g className="chart-hover">
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="chart-cross" />
              {series.map((s) =>
                s.points[hover] ? <circle key={s.name} cx={x(hover)} cy={y(s.points[hover].value)} r={3.5} className={`chart-dot chart-dot-${s.style}`} /> : null,
              )}
            </g>
          )}
        </svg>
      )}
      {hover != null && base[hover] && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(hover), 70), width - 70) }}>
          <div className="chart-tip-date">{fmtDate(base[hover].date, 'long')}</div>
          {series.map((s) =>
            s.points[hover] ? (
              <div key={s.name} className="chart-tip-row">
                <span className={`chart-key chart-key-${s.style}`} />
                <span>{s.name}</span>
                <strong className="num">{hidden ? '••••' : withCur(formatMoney(s.points[hover].value))}</strong>
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

function monotone(pts: readonly (readonly [number, number])[]): string {
  const n = pts.length;
  if (n < 2) return n ? `M${pts[0][0]},${pts[0][1]}` : '';
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    m.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + h * t[i]).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - h * t[i + 1]).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

/** Income vs. expense columns: income solid, expense hatched — distinguishable in pure grayscale and print. */
export function FlowBars({ data, height = 220, label }: { data: { date: string; income: Minor; expense: Minor }[]; height?: number; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const hidden = useHidden();
  const pid = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 4, r: 4, t: 12, b: 26 };
  const max = niceMax(Math.max(1, ...data.flatMap((d) => [d.income, d.expense])) * 1.05);
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const slot = iw / Math.max(1, data.length);
  const bw = Math.min(22, slot * 0.28);
  const revealed = useReveal([data.length, width > 0]);
  const h = (v: number) => (Math.max(0, v) / max) * ih;
  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label}>
          <defs>
            <pattern id={`h${pid}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="var(--neg)" fillOpacity="0.55" />
              <line x1="0" y1="0" x2="0" y2="5" stroke="var(--neg)" strokeWidth="2.4" />
            </pattern>
          </defs>
          {[0.5, 1].map((f) => (
            <line key={f} x1={pad.l} x2={width - pad.r} y1={pad.t + ih - ih * f} y2={pad.t + ih - ih * f} className="chart-grid" />
          ))}
          <line x1={pad.l} x2={width - pad.r} y1={pad.t + ih} y2={pad.t + ih} className="chart-zero" />
          {data.map((d, i) => {
            const cxp = pad.l + slot * i + slot / 2;
            return (
              <g key={d.date} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} className={hover != null && hover !== i ? 'chart-dim' : undefined}>
                <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill="transparent" />
                <rect
                  x={cxp - bw - 2}
                  width={bw}
                  rx={3}
                  y={pad.t + ih - (revealed ? h(d.income) : 0)}
                  height={revealed ? h(d.income) : 0}
                  className="chart-bar chart-bar-income"
                  style={{ transitionDelay: `${i * 40}ms` }}
                />
                <rect
                  x={cxp + 2}
                  width={bw}
                  rx={3}
                  y={pad.t + ih - (revealed ? h(d.expense) : 0)}
                  height={revealed ? h(d.expense) : 0}
                  fill={`url(#h${pid})`}
                  className="chart-bar chart-bar-expense"
                  style={{ transitionDelay: `${i * 40 + 20}ms` }}
                />
                <text x={cxp} y={height - 8} textAnchor="middle" className={hover === i ? 'chart-axis is-active' : 'chart-axis'}>
                  {MON[fromISO(d.date).getMonth()]}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {hover != null && data[hover] && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(pad.l + slot * hover + slot / 2, 80), width - 80) }}>
          <div className="chart-tip-date">
            {MON[fromISO(data[hover].date).getMonth()]} {fromISO(data[hover].date).getFullYear()}
          </div>
          <div className="chart-tip-row">
            <span className="chart-key chart-key-primary" />
            <span>Income</span>
            <strong className="num">{hidden ? '••••' : withCur(formatMoney(data[hover].income))}</strong>
          </div>
          <div className="chart-tip-row">
            <span className="chart-key chart-key-hatch" />
            <span>Spending</span>
            <strong className="num">{hidden ? '••••' : withCur(formatMoney(data[hover].expense))}</strong>
          </div>
          <div className="chart-tip-row chart-tip-net">
            <span />
            <span>Net</span>
            <strong className="num">{hidden ? '••••' : withCur(formatMoney(data[hover].income - data[hover].expense, { plus: true }))}</strong>
          </div>
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars (category breakdown). */
export function RankBars({ items, total }: { items: { id: string; name: string; value: Minor; icon?: string; color?: string }[]; total: Minor }) {
  const hidden = useHidden();
  const max = Math.max(1, ...items.map((i) => i.value));
  const revealed = useReveal([items.length]);
  return (
    <ul className="rank">
      {items.map((it, i) => (
        <li key={it.id} className="rank-row">
          <div className="rank-meta">
            <span className="rank-name">
              {it.color && <i className="rank-dot" style={{ background: it.color }} />}
              {it.name}
            </span>
            <span className="rank-pct num">{total > 0 ? Math.round((it.value / total) * 100) : 0}%</span>
            <span className="rank-val num">{hidden ? '••••' : withCur(formatMoney(it.value))}</span>
          </div>
          <div className="rank-track">
            <span className="rank-fill" style={{ transform: `scaleX(${revealed ? it.value / max : 0})`, transitionDelay: `${i * 45}ms`, background: it.color ?? 'var(--chart-1)' }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Tiny inline sparkline for account cards. */
export function Spark({ values, width = 96, height = 28 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * width, height - 2 - ((v - min) / (max - min || 1)) * (height - 4)] as const);
  return (
    <svg width={width} height={height} className="spark" aria-hidden>
      <path d={monotone(pts)} />
    </svg>
  );
}

/** Thin ring for goal progress. */
export function Ring({ value, size = 44, stroke = 3, color }: { value: number; size?: number; stroke?: number; color?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const revealed = useReveal([]);
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg width={size} height={size} className="ring" role="img" aria-label={`${Math.round(value * 100)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        className="ring-fill"
        style={color ? { stroke: color } : undefined}
        strokeWidth={stroke}
        strokeDasharray={c}
        strokeDashoffset={revealed ? c * (1 - v) : c}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-text num">
        {Math.round(value * 100)}%
      </text>
    </svg>
  );
}
