/**
 * The circuit the cars race on: a generic, hand-drawn track (not based on any real
 * circuit) with a long main straight, a hairpin, a dip and a run of esses.
 * Pure geometry, so the UI and the layout tests share exactly the same shape.
 *
 * The centre line is a closed centripetal Catmull-Rom spline through hand-placed
 * points, sampled into a dense polyline and indexed by arc length, so a lap
 * fraction t maps to an even distance along the track.
 */

export interface PathPoint {
  x: number;
  y: number;
  /** Unit normal pointing out of the loop. */
  nx: number;
  ny: number;
}

export interface TrackPath {
  /** Point at lap fraction t (0 = start line, 1 = a full lap), measured by distance along the track. */
  pointAt(t: number): PathPoint;
  /** Length of one lap in viewBox units. */
  length: number;
}

export interface Circuit extends TrackPath {
  /** SVG path data for the centre line. */
  d: string;
  /** SVG path data for the pit lane, which runs inside the main straight. */
  pitLane: string;
  /** Lap fractions where the pit lane leaves and rejoins the track. */
  pitEntry: number;
  pitExit: number;
}

export const CIRCUIT_VIEW = { width: 680, height: 352 } as const;

/** Control points, clockwise on screen, starting at the start/finish line on the main straight. */
export const CIRCUIT_POINTS: ReadonlyArray<readonly [number, number]> = [
  [310, 296], // start / finish
  [440, 296],
  [525, 292], // end of the main straight
  [572, 266], // turn 1
  [586, 214],
  [576, 138],
  [556, 84], // into the hairpin
  [520, 64],
  [486, 82], // hairpin exit
  [478, 116], // the dip
  [440, 132],
  [394, 124],
  [350, 102],
  [282, 74],
  [196, 68], // back straight
  [132, 84],
  [102, 130], // top-left corner
  [120, 176], // esses
  [104, 222],
  [124, 270],
  [180, 294], // onto the main straight
];

type Pt = { x: number; y: number };

/** One centripetal Catmull-Rom segment from p1 to p2 (Barry–Goldman), at u in 0..1. */
function catmullRom(p0: Pt, p1: Pt, p2: Pt, p3: Pt, u: number): Pt {
  const knot = (a: Pt, b: Pt) => Math.max(1e-6, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  const t0 = 0;
  const t1 = t0 + knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const lerp = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
    const w = (t - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w };
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

const SAMPLES_PER_SEGMENT = 32;
const PIT_OFFSET = 16;

/** Builds an arc-length-indexed track from closed control points. */
export function buildCircuit(points: ReadonlyArray<readonly [number, number]> = CIRCUIT_POINTS): Circuit {
  const ctrl = points.map(([x, y]) => ({ x, y }));
  const n = ctrl.length;
  const at = (i: number) => ctrl[((i % n) + n) % n]!;

  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      pts.push(catmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), s / SAMPLES_PER_SEGMENT));
    }
  }

  // Cumulative distance along the loop, closing back to the first point.
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i % pts.length]!;
    cum.push(cum[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const length = cum.at(-1)!;

  // Shoelace sign tells us which side of the direction of travel is "outside".
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  const outward = area > 0 ? 1 : -1;

  const pointAt = (t: number): PathPoint => {
    const frac = ((t % 1) + 1) % 1;
    const dist = frac * length;
    // Binary search for the sample segment containing dist.
    let lo = 0;
    let hi = pts.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! <= dist) lo = mid;
      else hi = mid;
    }
    const a = pts[lo]!;
    const b = pts[(lo + 1) % pts.length]!;
    const segLen = cum[lo + 1]! - cum[lo]! || 1;
    const w = (dist - cum[lo]!) / segLen;
    // Smooth the normal over a short window so corners don't snap labels around.
    const ahead = pts[(lo + 3) % pts.length]!;
    const behind = pts[(lo - 2 + pts.length) % pts.length]!;
    const dx = ahead.x - behind.x;
    const dy = ahead.y - behind.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: a.x + (b.x - a.x) * w,
      y: a.y + (b.y - a.y) * w,
      nx: (outward * dy) / len,
      ny: (outward * -dx) / len,
    };
  };

  const fmt = (v: number) => v.toFixed(1);
  const d = `M${pts.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join('L')}Z`;

  // Pit lane: peels off before the line, runs inside the straight, rejoins after it.
  const pitEntry = 0.9;
  const pitExit = 0.13;
  const span = 1 - pitEntry + pitExit;
  const lane: string[] = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const p = pointAt(pitEntry + span * u);
    // Ease in and out of the full offset over the first and last fifth.
    const ramp = Math.min(1, u / 0.2, (1 - u) / 0.2);
    const off = PIT_OFFSET * (ramp * ramp * (3 - 2 * ramp));
    lane.push(`${fmt(p.x - p.nx * off)},${fmt(p.y - p.ny * off)}`);
  }

  return { pointAt, length, d, pitLane: `M${lane.join('L')}`, pitEntry, pitExit };
}

export const CIRCUIT = buildCircuit();
