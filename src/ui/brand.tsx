/**
 * POCKET symbol: a P built from two cards (flat version of brand/icon.svg).
 * Grey stem card behind, page-coloured bowl card in front with the P counter cut through.
 */
export function Symbol({ size = 28, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <rect width="64" height="64" rx="15" fill="currentColor" />
      <rect x="17.4" y="15.4" width="9.8" height="35.4" rx="2.8" fill="var(--symbol-ink, var(--bg))" opacity=".42" transform="rotate(-5 22.3 33)" />
      <path
        fill="var(--symbol-ink, var(--bg))"
        fillRule="evenodd"
        d="M17.4 16.1a3.2 3.2 0 0 1 3.2-3.2h13a11.6 11.6 0 0 1 0 23.2h-13a3.2 3.2 0 0 1-3.2-3.2Z M27.2 21.1v6.8h6.1a3.4 3.4 0 0 0 0-6.8Z"
      />
    </svg>
  );
}

export function Wordmark({ height = 14 }: { height?: number }) {
  // Wide-tracked geometric caps; set as text for crisp rendering at any DPI.
  return (
    <span className="wordmark" style={{ fontSize: height }} aria-label="POCKET">
      POCKET
    </span>
  );
}

export function Lockup({ size = 26 }: { size?: number }) {
  return (
    <span className="lockup">
      <Symbol size={size} />
      <Wordmark height={Math.round(size * 0.5)} />
    </span>
  );
}

/** Oversized watermark for empty states and branded surfaces. Decorative only. */
export function Watermark({ text = 'POCKET' }: { text?: string }) {
  return (
    <div className="watermark" aria-hidden="true">
      {text}
    </div>
  );
}
