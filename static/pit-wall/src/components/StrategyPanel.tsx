import { useState } from 'react';
import type { CarTelemetry, StrategyResult } from '@domain/types';
import { FAILURE_COPY } from '@domain/failure';
import { asPitWallError, fetchStrategy } from '../api';

export function StrategyPanel({ cars, enabled, onResult }: {
  cars: CarTelemetry[];
  /** What-ifs need a forecast to compare against. */
  enabled: boolean;
  onResult: (r: StrategyResult | null) => void;
}) {
  const [cut, setCut] = useState<string[]>([]);
  const [capacity, setCapacity] = useState(0);
  const [result, setResult] = useState<StrategyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (k: string) => setCut((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetchStrategy({ cutEpics: cut, capacityChangePct: capacity });
      setResult(r);
      onResult(r);
    } catch (e) {
      const err = asPitWallError(e);
      setError(err.code === 'invalid_input' ? err.message : FAILURE_COPY[err.code].hint);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setCut([]);
    setCapacity(0);
    setResult(null);
    setError(null);
    onResult(null);
  }

  return (
    <section className="panel strategy">
      <div className="panel-head">
        <h2 className="panel-title">Strategy call</h2>
        <span className="panel-meta">What if…</span>
      </div>
      <div className="strategy-body">
        <fieldset className="strategy-cuts">
          <legend>Box (cut) epics</legend>
          {cars.map((c) => (
            <label key={c.epicKey} className={`chip ${cut.includes(c.epicKey) ? 'chip-on' : ''}`}>
              <input type="checkbox" checked={cut.includes(c.epicKey)} onChange={() => toggle(c.epicKey)} />
              {c.epicKey}
            </label>
          ))}
        </fieldset>
        <label className="strategy-capacity">
          <span>Capacity <b className="mono">{capacity > 0 ? '+' : ''}{capacity}%</b></span>
          <input type="range" min={-30} max={50} step={5} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
        </label>
        <div className="strategy-actions">
          <button className="primary-btn" onClick={run} disabled={busy || !enabled}>{busy ? 'Simulating…' : 'Run simulation'}</button>
          <button type="button" className="ghost-btn" onClick={reset}>Reset</button>
        </div>
        {!enabled && <p className="form-hint">Strategy calls unlock once there's completed work to forecast from.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {result && (
          <div className="strategy-result">
            <span className="mono">P85 {result.baseline.p85Date} → {result.scenario.p85Date}</span>
            <strong className={result.daysSavedP85 > 0 ? 'tone-ok' : result.daysSavedP85 < 0 ? 'tone-alert' : ''}>
              {result.daysSavedP85 > 0 ? `${result.daysSavedP85} days gained` : result.daysSavedP85 < 0 ? `${-result.daysSavedP85} days lost` : 'no change'}
            </strong>
            <span className="mono">
              On-time {Math.round((result.baseline.onTimeProbability ?? 0) * 100)}% → {Math.round((result.scenario.onTimeProbability ?? 0) * 100)}%
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
