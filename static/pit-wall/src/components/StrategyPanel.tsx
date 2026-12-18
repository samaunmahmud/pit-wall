import React, { useEffect, useRef, useState } from 'react';
import { FAILURE_COPY } from '@domain/failure';
import { daysBetween, shortDate } from '@domain/raceStatus';
import type { CarTelemetry, CutGain, DatedForecast, StrategyResult } from '@domain/types';
import { asPitWallError, fetchBestStrategy, fetchStrategy } from '../api';
import { describeStrategy, type OptimiserResult } from '@domain/optimiser';
import { TickNumber } from '../motion';
import { Term } from './Term';
import { plural } from '@domain/format';

const CAPACITY_STEPS = [-20, -10, 0, 10, 20] as const;
const STATE_TONE = { green: 'ok', amber: 'warn', red: 'alert' } as const;

/** Asks the panel to box one epic and simulate, e.g. from the engineer's call. */
export interface CutRequest {
  epicKey: string;
  /** Changes on every request, so asking for the same epic twice still runs. */
  id: number;
}

/**
 * What-if strategy calls: box (cut) epics and change capacity, and see the forecast
 * move. Each epic shows the days it would gain if boxed alone (computed with the
 * race), and every change re-runs the simulation, so there's no run button.
 */
export function StrategyPanel({ cars, gains, forecast, enabled, request, findRequest }: {
  cars: CarTelemetry[];
  gains: CutGain[];
  /** The current race forecast: the "before" side until a simulation returns. */
  forecast: DatedForecast;
  /** What-ifs need a forecast to compare against. */
  enabled: boolean;
  request?: CutRequest | null;
  /** Changes when something outside the panel (a shortcut, the hero) asks it to find a strategy. */
  findRequest?: number;
}) {
  const [cut, setCut] = useState<string[]>([]);
  const [capacity, setCapacity] = useState(0);
  const [result, setResult] = useState<StrategyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const runId = useRef(0);
  const [best, setBest] = useState<{ result: OptimiserResult; text: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const names = new Map(cars.map((c) => [c.epicKey, c.name]));

  /** Search every strategy call, then apply the cheapest one that makes the date: the panel re-simulates it live. */
  function findWay() {
    setSearching(true);
    setError(null);
    fetchBestStrategy()
      .then((r) => {
        setBest({ result: r, text: describeStrategy(r, (k) => names.get(k) ?? k) });
        if (r.best && (r.verdict === 'found' || r.verdict === 'out_of_reach')) {
          setCut(r.best.scenario.cutEpics ?? []);
          setCapacity(r.best.scenario.capacityChangePct ?? 0);
        }
      })
      .catch((e) => {
        const err = asPitWallError(e);
        setError(err.code === 'invalid_input' ? err.message : FAILURE_COPY[err.code].hint);
      })
      .finally(() => setSearching(false));
  }

  useEffect(() => {
    if (findRequest && enabled) {
      panel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      findWay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findRequest]);

  const changed = cut.length > 0 || capacity !== 0;

  // Re-run on every change; only the latest run's answer is kept.
  useEffect(() => {
    if (!enabled || !changed) {
      runId.current++; // drop any run still in flight
      setBusy(false);
      setResult(null);
      setError(null);
      return;
    }
    const id = ++runId.current;
    const timer = setTimeout(() => {
      setBusy(true);
      fetchStrategy({ cutEpics: cut, capacityChangePct: capacity })
        .then((r) => {
          if (id !== runId.current) return;
          setResult(r);
          setError(null);
        })
        .catch((e) => {
          if (id !== runId.current) return;
          const err = asPitWallError(e);
          setError(err.code === 'invalid_input' ? err.message : FAILURE_COPY[err.code].hint);
        })
        .finally(() => id === runId.current && setBusy(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [cut, capacity, enabled, changed]);

  useEffect(() => {
    if (!request || !enabled) return;
    setCut([request.epicKey]);
    setCapacity(0);
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    panel.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'nearest' });
    panel.current?.querySelector<HTMLInputElement>(`input[value="${request.epicKey}"]`)?.focus({ preventScroll: true });
  }, [request, enabled]);

  const toggle = (k: string) => {
    setBest(null);
    setCut((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));
  };
  function reset() {
    setBest(null);
    setCut([]);
    setCapacity(0);
  }

  const byKey = new Map(cars.map((c) => [c.epicKey, c]));
  const options = gains.filter((g) => byKey.has(g.epicKey));
  const before = result?.baseline ?? forecast;
  const after = result?.scenario;

  return (
    <section className="panel strategy" ref={panel} aria-labelledby="strategy-title">
      <div className="panel-head">
        <h2 id="strategy-title" className="panel-title"><Term id="strategy" /></h2>
        <span className="panel-meta">What if we box an epic or change capacity?</span>
        {enabled && <span className="tag tag-accent strategy-live">{busy ? 'Simulating' : 'Live simulation'}</span>}
      </div>

      {enabled && (
        <div className="find-way">
          <button type="button" className="primary-btn find-way-btn" onClick={findWay} disabled={searching}>
            {searching ? 'Searching strategies…' : 'Find a way to make the date'}
          </button>
          {best ? (
            <p className={`find-way-text tone-${best.result.verdict === 'found' || best.result.verdict === 'on_course' ? 'ok' : 'warn'}`} aria-live="polite">
              {best.text}
              {best.result.tried > 1 && <span className="find-way-meta"> {plural(best.result.tried, 'strategy', 'strategies')} simulated.</span>}
            </p>
          ) : (
            <p className="form-hint">Searches boxing epics and adding capacity for the cheapest call that makes the date likely (85%).</p>
          )}
        </div>
      )}

      {!enabled ? (
        <p className="form-hint">Strategy calls unlock once there's completed work to forecast from.</p>
      ) : (
        <>
          <fieldset className="cut-cards">
            <legend className="sr-only">Box (cut) epics</legend>
            {options.map((g) => {
              const car = byKey.get(g.epicKey)!;
              const on = cut.includes(g.epicKey);
              return (
                <label key={g.epicKey} className={`cut-card${on ? ' is-on' : ''}`}>
                  <input type="checkbox" value={g.epicKey} checked={on} onChange={() => toggle(g.epicKey)} />
                  <span className="cut-card-head">
                    <span className={`cut-dot tone-${STATE_TONE[car.state]}`} aria-hidden="true">●</span>
                    <span className="mono">{g.epicKey}</span>
                    <span className="cut-box" aria-hidden="true" />
                  </span>
                  <span className="cut-name">{car.name}</span>
                  <span className="cut-gain mono">
                    {g.restoresFinish
                      ? 'brings a finish into sight'
                      : g.daysGainedP85 > 0
                        ? `+${plural(g.daysGainedP85, 'day')} earlier`
                        : before.p85Date === null ? 'no finish in sight yet' : 'no change to P85'}
                  </span>
                  <span className="sr-only">, {plural(g.openItems, 'open item')}</span>
                </label>
              );
            })}
            {options.length === 0 && <p className="form-hint">Every epic is finished: nothing left to box.</p>}
          </fieldset>

          <div className="capacity-row">
            <span className="micro" id="capacity-label">Team capacity</span>
            <div className="segmented" role="radiogroup" aria-labelledby="capacity-label">
              {CAPACITY_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  role="radio"
                  aria-checked={capacity === step}
                  className={`seg mono${capacity === step ? ' is-on' : ''}`}
                  onClick={() => {
                    setBest(null);
                    setCapacity(step);
                  }}
                >
                  {step === 0 ? 'Now' : `${step > 0 ? '+' : ''}${step}%`}
                </button>
              ))}
            </div>
          </div>

          <div className={`strategy-result${after ? ' has-after' : ''}`} aria-live="polite">
            <Compare
              label="On-time chance"
              before={pct(before.onTimeProbability)}
              after={after && pct(after.onTimeProbability)}
              afterNode={after?.onTimeProbability !== undefined ? <><TickNumber value={Math.round(after.onTimeProbability * 100)} />%</> : undefined}
              tone={after && tone((after.onTimeProbability ?? 0) - (before.onTimeProbability ?? 0))}
              big
            />
            <Compare
              label="P85 finish"
              before={dm(before.p85Date)}
              after={after && dm(after.p85Date)}
              tone={after && p85Tone(before.p85Date, after.p85Date)}
            />
            {before.targetDate && (
              <Compare
                label="Gap to target"
                before={gap(before)}
                after={after && gap(after)}
                tone={after && (after.p85Date === null ? 'alert' : daysBetween(after.targetDate!, after.p85Date) > 0 ? 'warn' : 'ok')}
              />
            )}
            <div className="strategy-actions">
              {!changed && <span className="form-hint">Box an epic or change capacity to see the effect.</span>}
              {changed && <button type="button" className="ghost-btn" onClick={reset}>Reset</button>}
            </div>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}

function Compare({ label, before, after, afterNode, tone, big }: { label: string; before: string; after?: string; afterNode?: React.ReactNode; tone?: string; big?: boolean }) {
  return (
    <div className={`compare${big ? ' compare-big' : ''}`}>
      <span className="micro">{label}</span>
      <span className="compare-values mono">
        {after === undefined ? (
          <b>{before}</b>
        ) : (
          <>
            <span className="compare-before">{before}</span>
            <span aria-hidden="true" className="compare-arrow">→</span>
            <span className="sr-only">to</span>
            <b className={tone ? `tone-${tone}` : ''}>{afterNode ?? after}</b>
          </>
        )}
      </span>
    </div>
  );
}

/** Day and month: the year is in the hero headline. A P85 past the horizon is never a date. */
const dm = (iso: string | null) => (iso === null ? 'No finish' : shortDate(iso, iso));
/** Earlier is better; gaining or losing a finish at all beats any number of days. */
function p85Tone(before: string | null, after: string | null): string | undefined {
  if (before === null && after === null) return undefined;
  if (before === null) return 'ok';
  if (after === null) return 'alert';
  return tone(daysBetween(after, before));
}
const pct = (p?: number) => (p === undefined ? '—' : `${Math.round(p * 100)}%`);
const tone = (better: number) => (better > 0 ? 'ok' : better < 0 ? 'alert' : undefined);
function gap(f: DatedForecast): string {
  if (f.p85Date === null) return 'no finish';
  const d = daysBetween(f.targetDate!, f.p85Date);
  return d > 0 ? `+${plural(d, 'day')}` : d < 0 ? `−${plural(-d, 'day')}` : 'on target';
}
