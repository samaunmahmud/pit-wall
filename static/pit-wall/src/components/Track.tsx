import type { ReactNode } from 'react';
import { CIRCUIT, CIRCUIT_VIEW } from '@domain/circuit';
import { CHIP_LABEL, LANE_OFFSET, layoutTrack, type CarSlot, type LabelStyle } from '@domain/trackLayout';
import type { CarTelemetry } from '@domain/types';
import { useTweenList } from '../motion';
import { TopCar } from './RaceCar';
import { useSize } from '../useSize';
import { Term } from './Term';

const W = CIRCUIT_VIEW.width;
const H = CIRCUIT_VIEW.height;
const STATE_TEXT = { green: 'on track', amber: 'watch', red: 'box' } as const;
/** How far back the motion trail reaches, as a share of a lap. */
const TRAIL = 0.035;
const TRAIL_STEPS = 6;

const fmt = (v: number) => v.toFixed(1);

/** Smallest on-screen chip text, in CSS pixels. */
const MIN_CHIP_PX = 12;
const BASE_CHIP_FONT = 13;

/**
 * Chips are drawn in viewBox units, so they shrink with the circuit. Grow them
 * as the circuit gets smaller so the text never drops below MIN_CHIP_PX on screen;
 * layoutTrack keeps them apart at whatever size this returns.
 */
function chipStyle(renderedWidth: number): { label: LabelStyle; font: number } {
  const scale = renderedWidth > 0 ? renderedWidth / W : 1;
  const font = Math.min(24, Math.max(BASE_CHIP_FONT, MIN_CHIP_PX / scale));
  const k = font / BASE_CHIP_FONT;
  return { font, label: { charWidth: CHIP_LABEL.charWidth * k, padX: CHIP_LABEL.padX * k, height: CHIP_LABEL.height * k } };
}

/** Keeps a chip inside the drawing, whatever the layout did near the edges. */
function clampIntoView(slot: CarSlot): CarSlot {
  const hw = slot.labelW / 2 + 2;
  const hh = slot.labelH / 2 + 2;
  return {
    ...slot,
    labelX: Math.min(W - hw, Math.max(hw, slot.labelX)),
    labelY: Math.min(H - hh, Math.max(hh, slot.labelY)),
  };
}

/** Direction of travel at lap fraction t, in degrees for an SVG rotate(). */
function headingAt(t: number): number {
  const a = CIRCUIT.pointAt(Math.max(0, t - 0.003));
  const b = CIRCUIT.pointAt(Math.min(1, t + 0.003));
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

/** Point at lap fraction t, pushed sideways into a grid lane. */
function lanePoint(t: number, lane: number) {
  const p = CIRCUIT.pointAt(t);
  return { x: p.x + p.nx * LANE_OFFSET * lane, y: p.y + p.ny * LANE_OFFSET * lane };
}

export function Track({ cars, selected, onSelect, plan, replayDate, actions, children }: {
  cars: CarTelemetry[];
  /** Set while replaying a past day: shown in the header so nobody mistakes it for live. */
  replayDate?: string;
  /** Header buttons (the replay toggle). */
  actions?: ReactNode;
  /** Share of the race gone: where the ghost (plan) car sits. */
  plan?: number;
  selected: string | null;
  onSelect: (key: string) => void;
  /** Detail for the selected car, shown under the circuit. */
  children?: ReactNode;
}) {
  const byKey = new Map(cars.map((c) => [c.epicKey, c]));
  const [box, { width }] = useSize<HTMLDivElement>();
  const chip = chipStyle(width);
  // Cars launch from the line on load and glide along the track itself when progress
  // changes: the layout reruns on the tweened progress every frame.
  const progress = useTweenList(cars.map((c) => c.progress), { duration: 1200 });
  // The ghost joins the layout like a car, so it gets its own lane and its label
  // dodges the chips. Its key is its label text, which no Jira key can look like.
  const ghostKey = plan === undefined ? null : `Plan ${Math.round(plan * 100)}%`;
  const ghostSlot = (all: CarSlot[]) => all.find((s) => s.key === ghostKey);
  const laid = layoutTrack(
    [
      ...cars.map((c, i) => ({ key: c.epicKey, progress: progress[i] ?? c.progress })),
      ...(ghostKey ? [{ key: ghostKey, progress: plan! }] : []),
    ],
    CIRCUIT,
    chip.label,
  ).map(clampIntoView);
  const ghost = ghostSlot(laid);
  const slots = laid.filter((s) => s !== ghost);
  // Selected car drawn last, so its chip sits on top.
  slots.sort((a, b) => Number(a.key === selected) - Number(b.key === selected));

  const counts = { red: 0, amber: 0, green: 0 };
  for (const c of cars) counts[c.state]++;
  const start = CIRCUIT.pointAt(0);
  // A lap marker right where the ghost sits would print over its label; the ghost says the % instead.
  const quarter = [0.25, 0.5, 0.75]
    .filter((t) => plan === undefined || Math.abs(t - plan) > 0.06)
    .map((t) => ({ t, p: CIRCUIT.pointAt(t) }));
  const pitMid = CIRCUIT.pointAt(CIRCUIT.pitExit / 2);

  return (
    <section className="panel panel-live track" aria-labelledby="track-title">
      <div className="panel-head">
        <h2 id="track-title" className="panel-title"><Term id="circuit" /></h2>
        {replayDate && <span className="tag tag-accent replay-tag" title={`Showing ${replayDate}`}>Replay</span>}
        <span className="panel-meta track-summary">
          <span className="sum sum-red"><i aria-hidden="true" />{counts.red} box</span>
          <span className="sum sum-amber"><i aria-hidden="true" />{counts.amber} watch</span>
          <span className="sum sum-green"><i aria-hidden="true" />{counts.green} on track</span>
        </span>
        {actions}
      </div>
      <div ref={box} className="track-canvas">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="track-svg"
        role="group"
        aria-label="Circuit: epics positioned by progress to release, one lap is 100%"
        style={{
          ['--chip-font' as string]: `${chip.font}px`,
          ['--track-font' as string]: `${Math.min(20, Math.max(12, 9 / Math.max(0.01, width / W || 1)))}px`,
          ['--car-k' as string]: Math.min(1.6, chip.font / BASE_CHIP_FONT),
        }}
      >
        <defs>
          <filter id="glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="3.2" />
          </filter>
          <linearGradient id="tarmac" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1b232d" />
            <stop offset="1" stopColor="#131921" />
          </linearGradient>
        </defs>

        {/* Track: run-off glow, edge, tarmac, racing line. */}
        <path d={CIRCUIT.d} className="track-runoff" />
        <path d={CIRCUIT.d} className="track-edge" />
        <path d={CIRCUIT.d} className="track-surface" />
        <path d={CIRCUIT.pitLane} className="pit-lane" />
        <path d={CIRCUIT.d} className="track-line" />
        <text x={pitMid.x - pitMid.nx * 30} y={pitMid.y - pitMid.ny * 30} textAnchor="middle" dominantBaseline="central" className="track-label">
          Pit lane
        </text>

        {/* Lap markers inside the track: one lap is the whole release. */}
        {quarter.map(({ t, p }) => (
          <g key={t} aria-hidden="true">
            <line x1={p.x - p.nx * 9} y1={p.y - p.ny * 9} x2={p.x + p.nx * 9} y2={p.y + p.ny * 9} className="track-tick" />
            <text x={p.x - p.nx * 22} y={p.y - p.ny * 22} textAnchor="middle" dominantBaseline="central" className="track-label">
              {t * 100}%
            </text>
          </g>
        ))}

        {/* Start / finish: a chequered bar across the straight. */}
        <g aria-hidden="true">
          <line x1={start.x - start.nx * 11} y1={start.y - start.ny * 11} x2={start.x + start.nx * 11} y2={start.y + start.ny * 11} className="finish-white" />
          <line x1={start.x - start.nx * 11} y1={start.y - start.ny * 11} x2={start.x + start.nx * 11} y2={start.y + start.ny * 11} className="finish-black" />
          <text x={start.x + start.nx * 28} y={start.y + start.ny * 28} textAnchor="middle" dominantBaseline="central" className="track-label track-label-strong">
            Start / finish
          </text>
        </g>

        {ghost && <GhostCar slot={ghost} k={Math.min(1.6, chip.font / BASE_CHIP_FONT)} behind={cars.filter((c) => c.progress < plan!).length} />}

        {slots.map((slot) => (
          <Car key={slot.key} slot={slot} car={byKey.get(slot.key)!} selected={selected === slot.key} onSelect={onSelect} k={Math.min(1.6, chip.font / BASE_CHIP_FONT)} />
        ))}
      </svg>
      </div>
      {children}
    </section>
  );
}

/**
 * The plan line as a car: where an epic would be by now if it ran exactly to plan
 * (the share of race time gone). A car behind its ghost is behind plan. One ghost
 * serves every epic, because the plan is the same straight line for all of them.
 */
function GhostCar({ slot, k, behind }: { slot: CarSlot; k: number; behind: number }) {
  const x0 = slot.labelX - slot.labelW / 2;
  const y0 = slot.labelY - slot.labelH / 2;
  return (
    <g className="ghost" role="img" aria-label={`${slot.key} of the race gone. ${behind} epic${behind === 1 ? '' : 's'} behind plan.`}>
      <title>{`Plan line: an on-plan epic would be ${slot.key.replace('Plan ', '')} done by now`}</title>
      <line x1={fmt(slot.x)} y1={fmt(slot.y)} x2={fmt(slot.labelX)} y2={fmt(slot.labelY)} className="ghost-leader" />
      <g transform={`translate(${fmt(slot.x)} ${fmt(slot.y)}) rotate(${fmt(headingAt(slot.t))}) scale(${fmt(0.85 * k)})`}>
        <TopCar className="topcar-ghost" />
      </g>
      <rect x={fmt(x0)} y={fmt(y0)} width={fmt(slot.labelW)} height={slot.labelH} rx={4 * k} className="ghost-plate" />
      <text x={fmt(slot.labelX)} y={fmt(slot.labelY)} textAnchor="middle" dominantBaseline="central" className="chip-text ghost-text">
        {slot.key}
      </text>
    </g>
  );
}

function Car({ slot, car: c, selected, onSelect, k }: {
  k: number;
  slot: CarSlot;
  car: CarTelemetry;
  selected: boolean;
  onSelect: (key: string) => void;
}) {
  const pct = Math.round(c.progress * 100);
  const trail = Array.from({ length: TRAIL_STEPS + 1 }, (_, i) => lanePoint(Math.max(0, slot.t - TRAIL * (1 - i / TRAIL_STEPS)), slot.lane));
  const x0 = slot.labelX - slot.labelW / 2;
  const y0 = slot.labelY - slot.labelH / 2;
  return (
    <g
      // Only the selected car and box cars carry a plate; the rest show theirs on hover or
      // focus, so the circuit reads cleanly in a screenshot. The tower names every car.
      className={`car car-${c.state}${selected ? ' is-selected' : ''}${selected || c.state === 'red' ? ' has-plate' : ''}`}
      onClick={() => onSelect(c.epicKey)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(c.epicKey);
        }
      }}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      aria-label={`${c.epicKey} ${c.name}: ${pct}% done, ${STATE_TEXT[c.state]}`}
    >
      <title>{`${c.epicKey} ${c.name}: ${pct}% done`}</title>
      {/* Trail: segments fading out behind the car. */}
      {trail.slice(1).map((p, i) => (
        <line
          key={i}
          x1={fmt(trail[i]!.x)} y1={fmt(trail[i]!.y)} x2={fmt(p.x)} y2={fmt(p.y)}
          className="car-trail"
          style={{ opacity: ((i + 1) / TRAIL_STEPS) * 0.55 }}
        />
      ))}
      <line x1={fmt(slot.x)} y1={fmt(slot.y)} x2={fmt(slot.labelX)} y2={fmt(slot.labelY)} className="car-leader" />
      <circle cx={fmt(slot.x)} cy={fmt(slot.y)} r={11 * k} className="car-glow" filter="url(#glow)" />
      {selected && <circle cx={fmt(slot.x)} cy={fmt(slot.y)} r={15 * k} className="car-halo" />}
      <g transform={`translate(${fmt(slot.x)} ${fmt(slot.y)}) rotate(${fmt(headingAt(slot.t))}) scale(${fmt(0.85 * k)})`}>
        <TopCar />
      </g>
      {/* Number-plate chip with a status edge. */}
      <rect x={fmt(x0)} y={fmt(y0)} width={fmt(slot.labelW)} height={slot.labelH} rx={4 * k} className="chip-plate" />
      <rect x={fmt(x0)} y={fmt(y0)} width={4 * k} height={slot.labelH} rx={2 * k} className="chip-edge" />
      <text x={fmt(slot.labelX + 2 * k)} y={fmt(slot.labelY)} textAnchor="middle" dominantBaseline="central" className="chip-text">
        {c.epicKey}
      </text>
    </g>
  );
}
