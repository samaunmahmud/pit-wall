import { forecastTimeline, mostUrgentCall, raceHeadline, shortDate, type TimelineMark } from '@domain/raceStatus';
import type { DeliveryStatus } from '@domain/stakeholderUpdate';
import type { DatedForecast, RadioCall } from '@domain/types';
import { TickNumber } from '../motion';
import { useSize } from '../useSize';

const STATUS: Record<DeliveryStatus, { word: string; tone: string }> = {
  on_track: { word: 'On track', tone: 'ok' },
  at_risk: { word: 'At risk', tone: 'warn' },
  off_track: { word: 'Off track', tone: 'alert' },
  no_forecast: { word: 'No forecast', tone: 'faint' },
};

const PRIORITY_WORD = { box: 'BOX BOX', warning: 'WATCH', info: 'INFO' } as const;

/**
 * The three-second answer: will we make it (the odds), how far off are we (the
 * timeline), and what's the biggest problem (the most urgent call).
 */
export function HeroStrip({ forecast, reliable, radio, now, onSelectEpic }: {
  forecast: DatedForecast;
  reliable: boolean;
  radio: RadioCall[];
  now: string;
  onSelectEpic: (key: string) => void;
}) {
  const head = raceHeadline(forecast, reliable, now);
  const s = STATUS[head.status];
  const call = mostUrgentCall(radio);

  return (
    <section className={`hero hero-${s.tone}`} aria-labelledby="hero-verdict">
      <div className="hero-odds">
        <span className="micro">On-time chance</span>
        <span className={`hero-pct tone-${s.tone}`}>
          {head.pct === null ? '—' : <><TickNumber value={head.pct} duration={900} /><span className="hero-pct-unit">%</span></>}
        </span>
        <span className={`status-pill pill-${s.tone}`}>{s.word}</span>
      </div>

      <div className="hero-main">
        <p id="hero-verdict" className="hero-verdict">{head.verdict}</p>
        <p className="hero-detail">{head.detail}</p>
        {reliable && <ForecastTimeline forecast={forecast} now={now} slipDays={head.slipDays} />}
      </div>

      <aside className={`hero-call prio-${call?.priority ?? 'info'}`} aria-label="Most urgent radio call">
        <span className="micro">Most urgent</span>
        {call ? (
          <>
            <span className="hero-call-head">
              <span className="radio-prio">{PRIORITY_WORD[call.priority]}</span>
              {call.epicKey && <span className="radio-epic">{call.epicKey}</span>}
            </span>
            <p className="hero-call-msg">{call.message}</p>
            {call.epicKey && (
              <button type="button" className="link-btn" onClick={() => onSelectEpic(call.epicKey!)}>
                Show {call.epicKey} telemetry →
              </button>
            )}
          </>
        ) : (
          <p className="hero-call-msg tone-faint">Radio quiet. Clean air.</p>
        )}
      </aside>
    </section>
  );
}

const pctAt = (m?: TimelineMark) => `${((m?.at ?? 0) * 100).toFixed(2)}%`;

/** Today → P50…P95 as a range, P85 marked, the target as a flag, and the slip as a gap. */
function ForecastTimeline({ forecast, now, slipDays }: { forecast: DatedForecast; now: string; slipDays: number | null }) {
  const [rail, { width }] = useSize<HTMLDivElement>();
  const marks = Object.fromEntries(forecastTimeline(forecast, now).map((m) => [m.key, m])) as Partial<Record<TimelineMark['key'], TimelineMark>>;
  const { p50, p85, p95, target } = marks;
  const late = slipDays !== null && slipDays > 0;
  const label = [
    `Forecast finish: P50 ${forecast.p50Date}, P85 ${forecast.p85Date}, P95 ${forecast.p95Date}.`,
    target ? `Target ${target.date}.` : '',
    slipDays !== null ? (late ? `P85 is ${slipDays} days after target.` : `P85 is ${-slipDays} days before target.`) : '',
  ].join(' ');
  // Labels near the right end anchor leftwards so they stay inside the strip.
  // P85 is the label that matters; P50 and P95 step aside when they'd collide with it.
  // A label needs about 80px; before the first measure, assume there's room.
  // End-anchored labels sit wholly to one side of their mark, so they need more room.
  const minGap = (m: TimelineMark) => (width > 0 ? ((m.at > 0.82 ? 125 : 85) / width) : 0.2);
  const roomBeside = (m: TimelineMark) => !p85 || Math.abs(m.at - p85.at) >= minGap(m);
  // Day and month only: the axis is weeks long, and the full dates are in the label above.
  const day = (m: TimelineMark) => shortDate(m.date, m.date);
  const anchor = (m?: TimelineMark) => ((m?.at ?? 0) > 0.82 ? ' tl-end' : (m?.at ?? 0) < 0.06 ? ' tl-start' : '');
  // The target label sits to the left of its flag, leaving the right side for the slip
  // label; only near the left edge does it flip over.
  const targetAnchor = (m: TimelineMark) => (m.at < 0.2 ? ' tl-start' : ' tl-end');

  return (
    <div className="timeline" role="img" aria-label={label} ref={rail}>
      <div className="tl-rail">
        <span className="tl-today" style={{ left: '0%' }} />
        {p50 && p95 && <span className="tl-range" style={{ left: pctAt(p50), width: `calc(${pctAt(p95)} - ${pctAt(p50)})` }} />}
        {late && target && p85 && (
          <span className="tl-slip" style={{ left: pctAt(target), width: `calc(${pctAt(p85)} - ${pctAt(target)})` }}>
            <span className="tl-slip-label">+{slipDays}d</span>
          </span>
        )}
        {p85 && <span className={`tl-p85${late ? ' is-late' : ''}`} style={{ left: pctAt(p85) }} />}
        {target && (
          <span className={`tl-target${targetAnchor(target)}`} style={{ left: pctAt(target) }}>
            <span className="tl-flag-label">Target {shortDate(target.date, now)}</span>
          </span>
        )}
      </div>
      <div className="tl-labels" aria-hidden="true">
        <span className="tl-label tl-start" style={{ left: '0%' }}><b>Today</b></span>
        {p50 && roomBeside(p50) && <span className={`tl-label${anchor(p50)}`} style={{ left: pctAt(p50) }}><b>P50</b> {day(p50)}</span>}
        {p85 && <span className={`tl-label tl-label-strong${anchor(p85)}`} style={{ left: pctAt(p85) }}><b>P85</b> {day(p85)}</span>}
        {p95 && roomBeside(p95) && <span className={`tl-label${anchor(p95)}`} style={{ left: pctAt(p95) }}><b>P95</b> {day(p95)}</span>}
      </div>
    </div>
  );
}
