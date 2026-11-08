import type { CarTelemetry } from '@domain/types';

const W = 560;
const H = 320;
const CX = W / 2;
const CY = H / 2;
const RX = 230;
const RY = 120;

/** Cars run clockwise from the start/finish line at the top. Progress 1.0 = one full lap. */
function positionOf(progress: number) {
  const a = -Math.PI / 2 + Math.min(progress, 0.999) * Math.PI * 2;
  return { x: CX + RX * Math.cos(a), y: CY + RY * Math.sin(a) };
}

export function Track({ cars, selected, onSelect }: {
  cars: CarTelemetry[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <section className="panel track">
      <h2 className="panel-title">CIRCUIT · PROGRESS TO RELEASE</h2>
      <svg viewBox={`0 0 ${W} ${H}`} className="track-svg" role="img" aria-label="Epics positioned by progress">
        <ellipse cx={CX} cy={CY} rx={RX + 14} ry={RY + 14} className="track-edge" />
        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} className="track-surface" />
        <ellipse cx={CX} cy={CY} rx={RX - 14} ry={RY - 14} className="track-edge" />
        {Array.from({ length: 10 }, (_, i) => {
          const p = positionOf(i / 10);
          return <circle key={i} cx={p.x} cy={p.y} r={1.5} className="track-tick" />;
        })}
        <line x1={CX} y1={CY - RY - 18} x2={CX} y2={CY - RY + 18} className="finish-line" />
        <text x={CX + 8} y={CY - RY - 22} className="track-label">START / FINISH</text>
        <text x={CX} y={CY + 6} textAnchor="middle" className="track-center">
          {cars.filter((c) => c.state === 'red').length} BOX · {cars.filter((c) => c.state === 'amber').length} WATCH
        </text>

        {cars.map((c) => {
          const p = positionOf(c.progress);
          const isSel = selected === c.epicKey;
          return (
            <g key={c.epicKey} className={`car car-${c.state}`} onClick={() => onSelect(c.epicKey)}>
              {isSel && <circle cx={p.x} cy={p.y} r={16} className="car-halo" />}
              <circle cx={p.x} cy={p.y} r={9} className="car-dot" />
              <text x={p.x} y={p.y - 14} textAnchor="middle" className="car-label">{c.epicKey}</text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}
