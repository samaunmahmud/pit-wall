import { useState } from 'react';
import type { CarTelemetry, StrategyResult } from '@domain/types';
import { fetchStrategy } from '../api';

export function StrategyPanel({ cars, onResult }: {
  cars: CarTelemetry[];
  onResult: (r: StrategyResult | null) => void;
}) {
  const [cut, setCut] = useState<string[]>([]);
  const [capacity, setCapacity] = useState(0);
  const [result, setResult] = useState<StrategyResult | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (k: string) => setCut((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));

  async function run() {
    setBusy(true);
    try {
      const r = await fetchStrategy({ cutEpics: cut, capacityChangePct: capacity });
      setResult(r);
      onResult(r);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setCut([]);
    setCapacity(0);
    setResult(null);
    onResult(null);
  }

  return (
    <section className="panel strategy">
      <h2 className="panel-title">STRATEGY CALL · WHAT IF</h2>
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
          <span>Capacity {capacity > 0 ? '+' : ''}{capacity}%</span>
          <input type="range" min={-30} max={50} step={5} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
        </label>
        <div className="strategy-actions">
          <button className="primary-btn" onClick={run} disabled={busy}>{busy ? 'SIMULATING…' : 'RUN SIMULATION'}</button>
          <button className="ghost-btn" onClick={reset}>RESET</button>
        </div>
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
