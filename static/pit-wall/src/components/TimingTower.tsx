import type { KeyboardEvent, ReactNode } from 'react';
import { gaugeLevel, TELEMETRY_LIMITS } from '@domain/telemetry';
import { describeTyreTrend, type CarTrend, type RaceTrends } from '@domain/trends';
import type { CarTelemetry } from '@domain/types';
import { useTweenList } from '../motion';
import { CarAvatar } from './RaceCar';
import { Sparkline } from './Sparkline';
import { Term } from './Term';
import { plural } from '@domain/format';
import type { EpicContext } from '@domain/context';

export function TimingTower({ cars, trends, context, selected, onSelect, onOpen }: {
  cars: CarTelemetry[];
  /** Teamwork Graph links per epic key; absent when off. */
  context?: Record<string, EpicContext>;
  /** Absent while history loads or if it failed; the tower works without it. */
  trends?: RaceTrends;
  selected: string | null;
  onSelect: (key: string) => void;
  /** Opens the epic's garage (double click, or Enter on the selected row). */
  onOpen?: (key: string) => void;
}) {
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

  const done = useTweenList(cars.map((c) => Math.round(c.progress * 100)), { duration: 900 });

  return (
    <section className="panel panel-live tower" aria-labelledby="tower-title">
      <div className="panel-head">
        <h2 id="tower-title" className="panel-title"><Term id="tower" /></h2>
        <span className="panel-meta">{plural(cars.length, 'epic')} by progress</span>
      </div>
      <div className="tower-head" aria-hidden="true">
        <span className="pos-head">#</span><span>Epic</span><span className="num">Done</span><span className="num"><Term id="pace" inert /></span><span><Term id="tyre" inert>Tyre</Term></span><span><Term id="engineTemp" inert>Temp</Term></span>
      </div>
      <ol className="tower-list" onKeyDown={onKeyDown} aria-label="Epics by race position. Arrow keys move between them; Enter on the selected epic opens its garage.">
        {cars.map((c, i) => {
          const isSel = selected === c.epicKey;
          return (
            <li key={c.epicKey}>
              <button
                type="button"
                className={`tower-row state-${c.state} ${isSel ? 'is-selected' : ''}`}
                onClick={() => (isSel && onOpen ? onOpen(c.epicKey) : onSelect(c.epicKey))}
                aria-pressed={isSel}
                title={onOpen ? (isSel ? 'Open the garage' : 'Select; click again for the garage') : undefined}
              >
                <span className="pos mono">{i + 1}</span>
                <span className="epic">
                  <CarAvatar state={c.state} size={30} />
                  <span className="epic-text">
                    <span className="epic-name">{c.name}</span>
                    <span className="epic-meta">
                      <span className="epic-key">{c.epicKey}</span>
                      {c.state === 'green' ? (
                        <span className="sr-only">{STATE.green.word}</span>
                      ) : (
                        <span className={`tag tag-sm tag-${STATE[c.state].tone}`}>{STATE[c.state].word}</span>
                      )}
                      {context?.[c.epicKey] && <ContextChip ctx={context[c.epicKey]!} />}
                    </span>
                  </span>
                </span>
                <span className="num mono done-cell">
                  {Math.round(done[i] ?? 0)}%
                  <span className="done-bar" aria-hidden="true"><span style={{ width: `${(done[i] ?? 0)}%` }} /></span>
                </span>
                <Pace pace={c.pace} />
                <Gauge
                  value={c.tyreWear}
                  limits={TELEMETRY_LIMITS.tyreWear}
                  label="Tyre wear"
                  trend={<TrendArrow trend={trends?.[c.epicKey]} />}
                />
                <Gauge value={c.engineTemp} limits={TELEMETRY_LIMITS.engineTemp} label="Engine temp" />
              </button>
            </li>
          );
        })}
      </ol>
      <p className="tower-legend">
        <span><Term id="pace" /> 1.00 = on plan; <b className="tone-ok">▲</b> ahead, <b className="tone-warn">▼</b> behind.</span>
        <span>
          Gauges turn amber and red at their own limits (<Term id="tyre">tyre</Term> {TELEMETRY_LIMITS.tyreWear.watch}/{TELEMETRY_LIMITS.tyreWear.box},{' '}
          <Term id="engineTemp">temp</Term> {TELEMETRY_LIMITS.engineTemp.watch}/{TELEMETRY_LIMITS.engineTemp.box}). A row shows its worst signal.
        </span>
      </p>
    </section>
  );
}

const STATE = {
  green: { word: 'On track', tone: 'faint' },
  amber: { word: 'Watch', tone: 'warn' },
  red: { word: 'Box', tone: 'alert' },
} as const;

const TONE = { green: 'ok', amber: 'warn', red: 'alert' } as const;

/** Pace as a number with a shape cue: ▲ at or above plan, ▼ below it. */
function Pace({ pace }: { pace: number }) {
  const ahead = pace >= 1;
  const tone = ahead ? 'ok' : pace < TELEMETRY_LIMITS.pace.watch ? 'warn' : 'dim';
  return (
    <span className={`num mono pace tone-${tone}`} title={`Pace ${pace.toFixed(2)} (1.00 is on plan)`}>
      {pace.toFixed(2)}
      <span className="pace-arrow" aria-hidden="true">{ahead ? '▲' : '▼'}</span>
      <span className="sr-only">{ahead ? 'at or ahead of plan' : 'behind plan'}</span>
    </span>
  );
}

/**
 * A 0..100 gauge with its number, coloured by that channel's own limits (the
 * same ones the row state uses), with ticks marking where they sit.
 */
function Gauge({ value, limits, label, trend }: {
  value: number;
  limits: { watch: number; box: number };
  label: string;
  trend?: ReactNode;
}) {
  const tone = TONE[gaugeLevel(value, limits)];
  return (
    <span className={`gauge gauge-${tone}`} title={`${label} ${value} of 100 (watch at ${limits.watch}, box at ${limits.box})`}>
      <span className="gauge-top">
        <span className="gauge-num mono">{value}</span>
        {trend}
      </span>
      <span className="gauge-track" aria-hidden="true">
        <span className="gauge-fill" style={{ width: `${value}%` }} />
        <span className="gauge-tick" style={{ left: `${limits.watch}%` }} />
        <span className="gauge-tick" style={{ left: `${limits.box}%` }} />
      </span>
      <span className="sr-only">{`${label} ${value} of 100`}</span>
    </span>
  );
}

/** Shape (▲/▼) and text carry the meaning; colour only reinforces it. */
function TrendArrow({ trend }: { trend?: CarTrend }) {
  if (!trend || trend.tyreDirection === 'steady') return null;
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

export function TelemetryTrace({ car, trend, onOpenGarage }: { car: CarTelemetry; trend?: CarTrend; onOpenGarage?: (key: string) => void }) {
  const points = trend?.points ?? [];
  // Calendar days covered, not snapshot count: a skipped day still sits on the axis.
  const days = points.length > 1 ? daysBetween(points[0]!.date, points.at(-1)!.date) + 1 : 0;
  const tyreTone = TONE[gaugeLevel(car.tyreWear, TELEMETRY_LIMITS.tyreWear)];

  return (
    <div className="trace" aria-live="polite">
      <div className="trace-head">
        <span className="trace-title"><span className="trace-key">{car.epicKey}</span> {car.name}</span>
        <span className="trace-meta">
          {days ? `Last ${plural(days, 'day')}` : 'Today'}
          {onOpenGarage && (
            <button type="button" className="ghost-btn small" onClick={() => onOpenGarage(car.epicKey)}>Garage</button>
          )}
        </span>
      </div>
      {days === 0 ? (
        <p className="trace-empty">
          {trend ? 'History builds one snapshot a day. The first trend line appears after tomorrow’s snapshot.' : 'Loading history…'}
        </p>
      ) : (
        <dl className="trace-rows">
          <TraceRow
            name="Done"
            values={points.map((p) => p.progress)}
            min={0}
            max={1}
            value={pct(car.progress)}
            label={`Progress from ${pct(points[0]!.progress)} to ${pct(car.progress)} over ${plural(days, 'day')}`}
          />
          <TraceRow
            name="Pace"
            values={points.map((p) => p.pace)}
            min={0}
            max={Math.max(1.5, ...points.map((p) => p.pace))}
            value={car.pace.toFixed(2)}
            tone={car.pace < TELEMETRY_LIMITS.pace.watch ? 'warn' : 'telemetry'}
            label={`Pace now ${car.pace.toFixed(2)}, 1.00 is on schedule`}
          />
          <TraceRow
            name="Tyre"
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

/** Work outside the project this epic depends on, from Teamwork Graph. The full line is in the garage. */
function ContextChip({ ctx }: { ctx: EpicContext }) {
  const blocked = ctx.openBlockers.length > 0;
  return (
    <span className={`tag tag-sm tag-context${blocked ? ' is-blocked' : ''}`} title={ctx.line}>
      <span aria-hidden="true">⛓</span>
      <span className="context-chip-text" aria-hidden="true">{blocked ? ctx.openBlockers[0]!.projectKey : ctx.links.length}</span>
      <span className="sr-only">. {ctx.line}</span>
    </span>
  );
}
