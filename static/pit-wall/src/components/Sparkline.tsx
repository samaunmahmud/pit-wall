/**
 * Tiny line chart for one telemetry channel. Fixed vertical scale per channel
 * (not auto-fit), so a flat line really means "no change", not "zoomed in on noise".
 */
export function Sparkline({ values, min, max, tone = 'telemetry', label }: {
  values: number[];
  min: number;
  max: number;
  tone?: 'telemetry' | 'ok' | 'warn' | 'alert';
  /** Spoken summary; the chart itself is decorative to screen readers. */
  label: string;
}) {
  const W = 120;
  const H = 28;
  const PAD = 3;
  const span = max - min || 1;
  const x = (i: number) => (values.length < 2 ? W - PAD : PAD + (i * (W - 2 * PAD)) / (values.length - 1));
  const y = (v: number) => H - PAD - ((Math.min(max, Math.max(min, v)) - min) / span) * (H - 2 * PAD);
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = values.at(-1);

  // The SVG stretches to the cell width, so the end dot is HTML on top of it
  // (an SVG circle would be squashed into an oval).
  return (
    <span className={`spark spark-${tone}`} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <line className="spark-base" x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} />
        {values.length > 1 && <polyline className="spark-line" points={pts} />}
      </svg>
      {last !== undefined && (
        <span
          className="spark-dot"
          aria-hidden="true"
          style={{ left: `${(x(values.length - 1) / W) * 100}%`, top: `${(y(last) / H) * 100}%` }}
        />
      )}
    </span>
  );
}
