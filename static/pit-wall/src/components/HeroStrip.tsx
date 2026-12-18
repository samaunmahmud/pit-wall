import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { finishOdds, finishWindow, mostUrgentCall, oddsWords, raceHeadline, shortDate, type FinishWindow } from '@domain/raceStatus';
import type { DeliveryStatus } from '@domain/stakeholderUpdate';
import { finishDateWords } from '@domain/forecast';
import type { CarTelemetry, DatedForecast, RadioCall } from '@domain/types';
import { TickNumber } from '../motion';
import { BackdropCar } from './RaceCar';
import { useSize } from '../useSize';
import { Term } from './Term';
import { longDate, plural } from '@domain/format';

const STATUS: Record<DeliveryStatus, { word: string; tone: string }> = {
  on_track: { word: 'On track', tone: 'ok' },
  at_risk: { word: 'Watch · at risk', tone: 'warn' },
  off_track: { word: 'Box box · off track', tone: 'alert' },
  no_forecast: { word: 'No forecast', tone: 'faint' },
};

const CALL_TAG = { box: 'Box', warning: 'Watch', info: 'Radio' } as const;

/**
 * The three-second answer: will we make it (the odds), when will we finish (the
 * finish window), and what should we do about it (the engineer's call).
 */
export function HeroStrip({ forecast, reliable, radio, cars, now, targetAuto = false, onOpenSetup, onSelectEpic, onSimulateCut }: {
  forecast: DatedForecast;
  reliable: boolean;
  radio: RadioCall[];
  cars: CarTelemetry[];
  now: string;
  /** The target is Pit Wall's default, so say where it came from and where to change it. */
  targetAuto?: boolean;
  onOpenSetup?: () => void;
  /** Opens the epic's garage. */
  onSelectEpic: (key: string) => void;
  /** Runs the strategy call with this epic boxed. */
  onSimulateCut?: (key: string) => void;
}) {
  const boxCount = cars.filter((c) => c.state === 'red').length;
  const head = raceHeadline(forecast, reliable, now, boxCount);
  const s = STATUS[head.status];
  const call = mostUrgentCall(radio);
  const target = forecast.targetDate;

  return (
    <section className={`hero hero-${s.tone}`} aria-labelledby="hero-verdict">
      <BackdropCar className="hero-backdrop" />
      <div className="hero-odds">
        <span className="micro">{target ? `Chance of making ${shortDate(target, now)}` : 'On-time chance'}</span>
        <span className={`hero-pct tone-${s.tone}`}>
          {head.pct === null ? '—' : <><TickNumber value={head.pct} duration={900} /><span className="hero-pct-unit">%</span></>}
        </span>
        <span className={`tag tag-${s.tone}`}>{head.status === 'off_track' ? <Term id="box">{s.word}</Term> : s.word}</span>
        {target && targetAuto && (
          <p className="hero-target-source">
            <span>Target: <b>{longDate(target)}</b> · auto</span>
            {onOpenSetup && <button type="button" className="link-btn" onClick={onOpenSetup} aria-haspopup="dialog">Change in Race setup</button>}
          </p>
        )}
      </div>

      <div className="hero-main">
        <h1 id="hero-verdict" className="hero-verdict">{head.verdict}</h1>
        <p className="hero-detail">
          {head.detail}
          {reliable && forecast.finishInSight && <> <span className="hero-help"><Term id="finishWindow">How to read the forecast</Term></span></>}
        </p>
        {reliable && forecast.finishInSight && <FinishWindowChart forecast={forecast} now={now} slipDays={head.slipDays} />}
      </div>

      <aside className={`hero-call prio-${call?.priority ?? 'info'}`} aria-label="Engineer's call">
        <span className="hero-call-head">
          <span className="micro"><Term id="engineerCall" /></span>
          {call && (
            <span className={`tag tag-${call.priority === 'box' ? 'alert' : call.priority === 'warning' ? 'warn' : 'accent'}`}>
              {CALL_TAG[call.priority]}{call.epicKey ? ` ${call.epicKey}` : ''}
            </span>
          )}
        </span>
        {call ? (
          <>
            <p className="hero-call-msg">{call.message}</p>
            {call.epicKey && (
              <div className="hero-call-actions">
                {call.priority === 'box' && reliable && onSimulateCut && (
                  <button type="button" className="primary-btn" onClick={() => onSimulateCut(call.epicKey!)}>Simulate the cut</button>
                )}
                <button type="button" className="ghost-btn" onClick={() => onSelectEpic(call.epicKey!)}>
                  {call.epicKey} garage
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="hero-call-msg tone-faint">Radio quiet. Clean air.</p>
        )}
      </aside>
    </section>
  );
}

const BAR_AREA = 78;
const LABEL_W = 64;

type MarkKey = 'today' | 'target' | 'p50' | 'p85' | 'p95';
interface Mark { key: MarkKey; week: number; name: string; date: string; tone?: string }

/**
 * The forecast histogram, folded into the hero: one bar per week from today, green
 * when that week makes the target and red when it doesn't. The gap from the target
 * to the P85 finish is boxed and labelled, and the percentiles sit under the axis.
 * It is also a slider: point at (or arrow to) any week to read the chance of
 * finishing by then, the question a lead gets asked about dates nobody planned for.
 */
function FinishWindowChart({ forecast, now, slipDays }: { forecast: DatedForecast; now: string; slipDays: number | null }) {
  const [box, { width }] = useSize<HTMLDivElement>();
  const [probe, setProbe] = useState<number | null>(null);
  const win: FinishWindow = finishWindow(forecast, now);
  const lastCol = win.span - 1;
  const odds = probe === null ? null : finishOdds(forecast, probe);
  const restWeek = Math.round(win.marks.target !== undefined ? Math.max(0, win.marks.target - 1) : win.marks.p85);
  const late = slipDays !== null && slipDays > 0;
  const colW = width > 0 ? width / win.span : 0;
  const x = (week: number) => (week + 0.5) * colW;
  const barW = Math.max(3, Math.min(14, colW * 0.62));

  // Day and month only: the axis spans weeks, and the full dates are in the headline and label.
  const dm = (iso: string) => shortDate(iso, iso);
  const marks: Mark[] = [{ key: 'today', week: -0.5, name: 'Today', date: dm(now) }];
  // A percentile past the forecast horizon has no date, so it gets no mark.
  if (forecast.p50Date) marks.push({ key: 'p50', week: win.marks.p50, name: 'P50', date: dm(forecast.p50Date) });
  if (forecast.p85Date) marks.push({ key: 'p85', week: win.marks.p85, name: 'P85', date: dm(forecast.p85Date), tone: late ? 'alert' : undefined });
  if (forecast.p95Date) marks.push({ key: 'p95', week: win.marks.p95, name: 'P95', date: dm(forecast.p95Date) });
  if (win.marks.target !== undefined && forecast.targetDate) {
    marks.push({ key: 'target', week: win.marks.target - 0.5, name: 'Target', date: dm(forecast.targetDate), tone: 'warn' });
  }
  // Labels need about LABEL_W px; when two would collide, the more important one stays.
  const ORDER: MarkKey[] = ['today', 'target', 'p85', 'p50', 'p95'];
  const shown: Mark[] = [];
  for (const k of ORDER) {
    const m = marks.find((mm) => mm.key === k);
    if (m && shown.every((o) => Math.abs(x(o.week) - x(m.week)) >= LABEL_W)) shown.push(m);
  }
  const targetX = win.marks.target !== undefined ? x(win.marks.target - 0.5) : null;
  const p85X = x(win.marks.p85) + barW / 2 + 3;

  const label = [
    `Finish forecast from ${forecast.trials.toLocaleString('en-GB')} simulated races:`,
    `P50 ${finishDateWords(forecast.p50Date, forecast)}, P85 ${finishDateWords(forecast.p85Date, forecast)}, P95 ${finishDateWords(forecast.p95Date, forecast)}.`,
    forecast.targetDate ? `Target ${forecast.targetDate}.` : '',
    slipDays !== null ? (late ? `P85 is ${plural(slipDays, 'day')} after target.` : `P85 is ${plural(-slipDays, 'day')} before target.`) : '',
  ].join(' ');

  const weekAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(lastCol, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * win.span)));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = probe ?? restWeek;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp' ? from + 1
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? from - 1
      : e.key === 'Home' ? 0
      : e.key === 'End' ? lastCol
      : e.key === 'Escape' ? null
      : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setProbe(next === null ? null : Math.max(0, Math.min(lastCol, next)));
  };
  const readout = odds
    ? `${oddsWords(odds.chance)} chance of finishing by ${shortDate(odds.date, now)}`
    : 'Point at any week to read the odds of finishing by then.';
  const probeX = odds ? x(odds.week) + barW / 2 + 2 : 0;
  const bubbleAnchor = probeX > width - 90 ? 'end' : probeX < 90 ? 'start' : 'middle';

  return (
    <div
      className={`fw${odds ? ' fw-probing' : ''}`}
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={lastCol}
      aria-valuenow={odds?.week ?? restWeek}
      aria-valuetext={odds ? readout : `Week ${restWeek}. Use the arrow keys to read the odds for each week.`}
      onPointerMove={(e) => setProbe(weekAt(e))}
      onPointerDown={(e) => setProbe(weekAt(e))}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setProbe(null)}
      onKeyDown={onKey}
      onBlur={() => setProbe(null)}
    >
      {width > 0 && (
        <svg width={width} height={BAR_AREA + 40} className="fw-svg" aria-hidden="true">
          {!odds && late && targetX !== null && p85X > targetX && (
            <g className="fw-slip">
              <rect x={targetX} y={14} width={p85X - targetX} height={BAR_AREA - 14} rx={2} />
              <text x={(targetX + p85X) / 2} y={9} textAnchor="middle">+{plural(slipDays, 'day')}</text>
            </g>
          )}
          {win.bars.map((b) =>
            b.tail ? (
              <rect key={b.week} x={x(b.week) - barW / 2} y={BAR_AREA - 2} width={barW} height={2} className={b.late ? 'fw-late' : 'fw-ok'} />
            ) : (
              <rect
                key={b.week}
                x={x(b.week) - barW / 2}
                y={BAR_AREA - Math.max(3, b.height * (BAR_AREA - 22))}
                width={barW}
                height={Math.max(3, b.height * (BAR_AREA - 22))}
                rx={1.5}
                className={`${b.late ? 'fw-late' : 'fw-ok'}${odds && b.week > odds.week ? ' fw-after' : ''}`}
                style={{ animationDelay: `${b.week * 25}ms` }}
              />
            ),
          )}
          <line x1={0} x2={width} y1={BAR_AREA + 0.5} y2={BAR_AREA + 0.5} className="fw-axis" />
          {shown.map((m) => {
            const mx = Math.max(0.5, x(m.week));
            const anchor = mx > width - LABEL_W / 2 ? 'end' : mx < LABEL_W / 2 ? 'start' : 'middle';
            return (
              <g key={m.key} className={`fw-mark${m.tone ? ` fw-${m.tone}` : ''}`}>
                <line x1={mx} x2={mx} y1={BAR_AREA - (m.key === 'target' ? BAR_AREA - 14 : 0)} y2={BAR_AREA + 5} />
                <text x={mx} y={BAR_AREA + 19} textAnchor={anchor} className="fw-name">{m.name}</text>
                <text x={mx} y={BAR_AREA + 33} textAnchor={anchor} className="fw-date">{m.date}</text>
              </g>
            );
          })}
          {odds && (
            <g className={`fw-probe fw-probe-${odds.chance >= 0.8 ? 'ok' : odds.chance >= 0.5 ? 'warn' : 'alert'}`}>
              <rect x={0} y={0} width={Math.max(0, probeX)} height={BAR_AREA} className="fw-probe-fill" />
              <line x1={probeX} x2={probeX} y1={12} y2={BAR_AREA + 5} />
              <text x={probeX + (bubbleAnchor === 'start' ? 4 : bubbleAnchor === 'end' ? -4 : 0)} y={9} textAnchor={bubbleAnchor}>
                <tspan className="fw-probe-pct">{oddsWords(odds.chance)}</tspan>
                <tspan className="fw-probe-date"> by {shortDate(odds.date, now)}</tspan>
              </text>
            </g>
          )}
        </svg>
      )}
      <p className="fw-hint" aria-hidden="true">{readout}</p>
    </div>
  );
}
