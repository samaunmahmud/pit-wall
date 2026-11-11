import { TRACK_GEOMETRY, TRACK_VIEW, layoutTrack } from '@domain/trackLayout';
import type { CarTelemetry } from '@domain/types';

const W = TRACK_VIEW.width;
const H = TRACK_VIEW.height;
const { cx: CX, cy: CY, rx: RX, ry: RY } = TRACK_GEOMETRY;

/** Plain lap position for the track markings (cars use layoutTrack). */
function positionOf(t: number) {
  const a = -Math.PI / 2 + t * Math.PI * 2;
  return { x: CX + RX * Math.cos(a), y: CY + RY * Math.sin(a) };
}

const STATE_TEXT = { green: 'on track', amber: 'watch', red: 'box' } as const;

export function Track({ cars, selected, onSelect }: {
  cars: CarTelemetry[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const byKey = new Map(cars.map((c) => [c.epicKey, c]));
  return (
    <section className="panel track">
      <h2 className="panel-title">CIRCUIT · PROGRESS TO RELEASE</h2>
      <svg viewBox={`0 0 ${W} ${H}`} className="track-svg" role="group" aria-label="Circuit: epics positioned by progress to release">
        <ellipse cx={CX} cy={CY} rx={RX + 14} ry={RY + 14} className="track-edge" />
        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} className="track-surface" />
        <ellipse cx={CX} cy={CY} rx={RX - 14} ry={RY - 14} className="track-edge" />
        {Array.from({ length: 10 }, (_, i) => {
          const p = positionOf(i / 10);
          return <circle key={i} cx={p.x} cy={p.y} r={1.5} className="track-tick" />;
        })}
        <line x1={CX} y1={CY - RY - 18} x2={CX} y2={CY - RY + 18} className="finish-line" />
        <text x={CX} y={14} textAnchor="middle" className="track-label">START / FINISH</text>
        <text x={CX} y={CY + 6} textAnchor="middle" className="track-center">
          {cars.filter((c) => c.state === 'red').length} BOX · {cars.filter((c) => c.state === 'amber').length} WATCH
        </text>

        {/* Tied cars are spread into a staggered grid; the timing tower has exact figures. */}
        {layoutTrack(cars.map((c) => ({ key: c.epicKey, progress: c.progress }))).map((slot) => {
          const c = byKey.get(slot.key)!;
          const isSel = selected === c.epicKey;
          return (
            <g
              key={c.epicKey}
              className={`car car-${c.state}`}
              onClick={() => onSelect(c.epicKey)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(c.epicKey);
                }
              }}
              tabIndex={0}
              role="button"
              aria-pressed={isSel}
              aria-label={`${c.epicKey} ${c.name}: ${Math.round(c.progress * 100)}% done, ${STATE_TEXT[c.state]}`}
            >
              <title>{`${c.epicKey} ${c.name}: ${Math.round(c.progress * 100)}% done`}</title>
              {isSel && <circle cx={slot.x} cy={slot.y} r={16} className="car-halo" />}
              <circle cx={slot.x} cy={slot.y} r={9} className="car-dot" />
              <text x={slot.labelX} y={slot.labelY} textAnchor="middle" dominantBaseline="central" className="car-label">
                {c.epicKey}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}
