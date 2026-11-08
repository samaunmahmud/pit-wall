import type { CarTelemetry } from '@domain/types';

export function TimingTower({ cars, selected, onSelect }: {
  cars: CarTelemetry[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <section className="panel tower">
      <h2 className="panel-title">TIMING TOWER</h2>
      <div className="tower-head">
        <span>POS</span><span>EPIC</span><span>DONE</span><span>PACE</span><span>TYRE</span><span>TEMP</span>
      </div>
      <ol className="tower-list">
        {cars.map((c, i) => (
          <li key={c.epicKey}>
            <button
              className={`tower-row state-${c.state} ${selected === c.epicKey ? 'is-selected' : ''}`}
              onClick={() => onSelect(c.epicKey)}
            >
              <span className="pos">{String(i + 1).padStart(2, '0')}</span>
              <span className="epic">
                <span className="epic-key">{c.epicKey}</span>
                <span className="epic-name">{c.name}</span>
              </span>
              <span className="mono">{Math.round(c.progress * 100)}%</span>
              <span className={`mono ${c.pace < 0.85 ? 'tone-warn' : ''}`}>{c.pace.toFixed(2)}</span>
              <Gauge value={c.tyreWear} />
              <Gauge value={c.engineTemp} />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Gauge({ value }: { value: number }) {
  const tone = value >= 70 ? 'alert' : value >= 40 ? 'warn' : 'ok';
  return (
    <span className="gauge" title={`${value}/100`}>
      <span className={`gauge-fill bg-${tone}`} style={{ width: `${value}%` }} />
    </span>
  );
}
