import type { KeyboardEvent } from 'react';
import { describeTyreTrend, type CarTrend, type RaceTrends } from '@domain/trends';
import type { CarTelemetry } from '@domain/types';
import { Sparkline } from './Sparkline';

export function TimingTower({ cars, trends, selected, onSelect }: {
  cars: CarTelemetry[];
  /** Absent while history loads or if it failed; the tower works without it. */
  trends?: RaceTrends;
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const selectedCar = cars.find((c) => c.epicKey === selected);
  const selectedTrend = selected ? trends?.[selected] : undefined;

  // Arrow keys move along the tower and select as they go, like scrolling a timing screen.
  const onKeyDown = (e: KeyboardEvent<HTMLOListElement>) => {
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.tower-row'));
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next =
      e.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1)
      : e.key === 'ArrowUp' ? Math.max(at - 1, 0)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? rows.length - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    rows[next]!.focus();
    onSelect(cars[next]!.epicKey);
  };

  return (
    <section className="panel tower">
      <h2 className="panel-title">TIMING TOWER</h2>
      <div className="tower-head">
        <span>POS</span><span>EPIC</span><span>DONE</span><span>PACE</span><span>TYRE</span><span>TEMP</span>
      </div>
      <ol className="tower-list" onKeyDown={onKeyDown} aria-label="Epics by race position. Arrow keys move between them.">
        {cars.map((c, i) => (
          <li key={c.epicKey}>
            <button
              className={`tower-row state-${c.state} ${selected === c.epicKey ? 'is-selected' : ''}`}
              onClick={() => onSelect(c.epicKey)}
              aria-pressed={selected === c.epicKey}
            >
              <span className="pos">{String(i + 1).padStart(2, '0')}</span>
              <span className="epic">
                <span className="epic-key">{c.epicKey}</span>
                <span className="epic-name">{c.name}</span>
              </span>
              <span className="mono">{Math.round(c.progress * 100)}%</span>
              <span className={`mono ${c.pace < 0.85 ? 'tone-warn' : ''}`}>{c.pace.toFixed(2)}</span>
              <span className="tyre-cell">
                <Gauge value={c.tyreWear} label="tyre wear" />
                <TrendArrow trend={trends?.[c.epicKey]} />
              </span>
              <Gauge value={c.engineTemp} label="engine temp" />
            </button>
          </li>
        ))}
      </ol>
      {selectedCar && <TelemetryTrace car={selectedCar} trend={selectedTrend} />}
    </section>
  );
}

function Gauge({ value, label }: { value: number; label: string }) {
  const tone = value >= 70 ? 'alert' : value >= 40 ? 'warn' : 'ok';
  return (
    <span className="gauge" title={`${label} ${value}/100`}>
      <span className={`gauge-fill bg-${tone}`} style={{ width: `${value}%` }} />
      <span className="sr-only">{`${label} ${value} of 100`}</span>
    </span>
  );
}

/** Shape (▲/▼) and text carry the meaning; colour only reinforces it. */
function TrendArrow({ trend }: { trend?: CarTrend }) {
  if (!trend || trend.tyreDirection === 'steady') return <span className="trend-arrow" aria-hidden="true" />;
  const rising = trend.tyreDirection === 'rising';
  const text = describeTyreTrend(trend);
  return (
    <span className={`trend-arrow ${rising ? 'tone-alert' : 'tone-ok'}`} title={text}>
      <span aria-hidden="true">{rising ? '▲' : '▼'}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const pct = (v: number) => `${Math.round(v * 100)}%`;

function TelemetryTrace({ car, trend }: { car: CarTelemetry; trend?: CarTrend }) {
  const points = trend?.points ?? [];
  // Calendar days covered, not snapshot count: a skipped day still sits on the axis.
  const days = points.length > 1 ? daysBetween(points[0]!.date, points.at(-1)!.date) + 1 : 0;
  const tyreTone = car.tyreWear >= 70 ? 'alert' : car.tyreWear >= 40 ? 'warn' : 'ok';

  return (
    <div className="trace" aria-live="polite">
      <div className="trace-head">
        <span className="trace-title">TELEMETRY TRACE</span>
        <span className="trace-meta mono">{car.epicKey} · {days ? `${days} DAYS` : 'TODAY'}</span>
      </div>
      {days === 0 ? (
        <p className="trace-empty">
          {trend ? 'History builds one snapshot a day. The first trend line appears after tomorrow’s snapshot.' : 'Loading history…'}
        </p>
      ) : (
        <dl className="trace-rows">
          <TraceRow
            name="DONE"
            values={points.map((p) => p.progress)}
            min={0}
            max={1}
            value={pct(car.progress)}
            label={`Progress from ${pct(points[0]!.progress)} to ${pct(car.progress)} over ${days} days`}
          />
          <TraceRow
            name="PACE"
            values={points.map((p) => p.pace)}
            min={0}
            max={Math.max(1.5, ...points.map((p) => p.pace))}
            value={car.pace.toFixed(2)}
            tone={car.pace < 0.85 ? 'warn' : 'telemetry'}
            label={`Pace now ${car.pace.toFixed(2)}, 1.00 is on schedule`}
          />
          <TraceRow
            name="TYRE"
            values={points.map((p) => p.tyreWear)}
            min={0}
            max={100}
            value={`${car.tyreWear}`}
            tone={tyreTone}
            label={trend ? describeTyreTrend(trend) : `Tyre wear ${car.tyreWear}`}
          />
        </dl>
      )}
    </div>
  );
}

function TraceRow({ name, values, min, max, value, tone, label }: {
  name: string;
  values: number[];
  min: number;
  max: number;
  value: string;
  tone?: 'telemetry' | 'ok' | 'warn' | 'alert';
  label: string;
}) {
  return (
    <div className="trace-row">
      <dt>{name}</dt>
      <dd className="trace-chart"><Sparkline values={values} min={min} max={max} tone={tone} label={label} /></dd>
      <dd className="trace-value mono">{value}</dd>
    </div>
  );
}
