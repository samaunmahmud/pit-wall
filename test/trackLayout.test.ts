import { describe, expect, it } from 'vitest';
import { CIRCUIT, CIRCUIT_POINTS, CIRCUIT_VIEW } from '../src/domain/circuit';
import {
  CHIP_LABEL,
  CROSS_LANE_GAP,
  LINE_CLEARANCE,
  SAME_LANE_GAP,
  TRACK_VIEW,
  carBox,
  labelBox,
  layoutTrack,
  type Box,
  type CarSlot,
} from '../src/domain/trackLayout';

const KEYS = ['PIT-1', 'PIT-2', 'PIT-3', 'PIT-4', 'PIT-5', 'PIT-6'];
const field = (progress: number[], keys = KEYS) => progress.map((p, i) => ({ key: keys[i]!, progress: p }));

/** Overlap with a 1px margin on each box, so "touching" counts as unreadable too. */
const M = 1;
const overlaps = (a: Box, b: Box) => a.x0 - M < b.x1 + M && b.x0 - M < a.x1 + M && a.y0 - M < b.y1 + M && b.y0 - M < a.y1 + M;
const inView = (b: Box) => b.x0 >= 0 && b.y0 >= 0 && b.x1 <= TRACK_VIEW.width && b.y1 <= TRACK_VIEW.height;

/** Every label readable: no label touches another label or any car, cars don't touch, all in view. */
function expectReadable(slots: CarSlot[]) {
  for (const a of slots) {
    expect(inView(labelBox(a)), `${a.key} label in view`).toBe(true);
    for (const b of slots) {
      if (a === b) continue;
      expect(overlaps(labelBox(a), labelBox(b)), `${a.key} label vs ${b.key} label`).toBe(false);
      expect(overlaps(labelBox(a), carBox(b)), `${a.key} label vs ${b.key} car`).toBe(false);
      expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.key} car vs ${b.key} car`).toBeGreaterThanOrEqual(18);
    }
  }
}

/** Keys from the back of the field to the front, by displayed position. */
const trackOrder = (slots: CarSlot[]) => [...slots].sort((a, b) => a.t - b.t).map((s) => s.key);

const CASES: Record<string, number[]> = {
  'all at 0%': [0, 0, 0, 0, 0, 0],
  'all at 100%': [1, 1, 1, 1, 1, 1],
  'all at 25% (side of track)': [0.25, 0.25, 0.25, 0.25, 0.25, 0.25],
  'all at 50% (bottom)': [0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
  'half at 0%, half at 100%': [1, 1, 1, 0, 0, 0],
  'three clusters': [0.78, 0.5, 0.5, 0.5, 0.27, 0.25],
  'two near-tie clusters': [0.62, 0.61, 0.6, 0.31, 0.3, 0.29],
  'spread out': [0.86, 0.79, 0.59, 0.5, 0.37, 0.33],
};

describe('layoutTrack', () => {
  it('handles an empty field', () => {
    expect(layoutTrack([])).toEqual([]);
  });

  for (const [name, progress] of Object.entries(CASES)) {
    it(`keeps every car and label readable: ${name}`, () => {
      expectReadable(layoutTrack(field(progress)));
    });
  }

  it('also keeps a bigger field of ten tied cars readable', () => {
    const keys = Array.from({ length: 10 }, (_, i) => `PIT-${i + 10}`);
    expectReadable(layoutTrack(field(new Array(10).fill(0), keys)));
  });

  it('separates tied cars along the track, alternating lanes from the leader on the outside', () => {
    const slots = layoutTrack(field([0.5, 0.5, 0.5, 0.5]));
    const sorted = [...slots].sort((a, b) => a.t - b.t);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]!.t - sorted[i - 1]!.t).toBeCloseTo(CROSS_LANE_GAP, 9);
      expect(sorted[i]!.lane).toBe(-sorted[i - 1]!.lane);
    }
    expect(sorted.at(-1)!.lane).toBe(1);
    // The grid is centred on the real progress.
    const mean = sorted.reduce((s, x) => s + x.t, 0) / sorted.length;
    expect(mean).toBeCloseTo(0.5, 9);
  });

  it('orders tied cars like the timing tower: higher in the tower = further ahead', () => {
    expect(trackOrder(layoutTrack(field([0, 0, 0])))).toEqual(['PIT-3', 'PIT-2', 'PIT-1']);
  });

  it('keeps the true order of cars that do not tie, even when spacing pushes them', () => {
    const progress = [0.52, 0.5, 0.49, 0.47, 0.2, 0.0];
    expect(trackOrder(layoutTrack(field(progress)))).toEqual(['PIT-6', 'PIT-5', 'PIT-4', 'PIT-3', 'PIT-2', 'PIT-1']);
  });

  it('does not move well-separated cars and keeps them on the centre line', () => {
    const slots = layoutTrack(field([0.8, 0.6, 0.4, 0.2]));
    for (const s of slots) {
      expect(s.lane).toBe(0);
      expect(s.t).toBeCloseTo(field([0.8, 0.6, 0.4, 0.2]).find((c) => c.key === s.key)!.progress, 9);
    }
  });

  it('keeps unstarted cars after the line and finished cars before it, never crossing', () => {
    const slots = layoutTrack(field([1, 1, 1, 0, 0, 0]));
    for (const s of slots) {
      expect(s.t).toBeGreaterThanOrEqual(LINE_CLEARANCE - 1e-12);
      expect(s.t).toBeLessThanOrEqual(1 - LINE_CLEARANCE + 1e-12);
    }
    const finished = slots.filter((s) => ['PIT-1', 'PIT-2', 'PIT-3'].includes(s.key));
    const unstarted = slots.filter((s) => ['PIT-4', 'PIT-5', 'PIT-6'].includes(s.key));
    expect(Math.min(...finished.map((s) => s.t))).toBeGreaterThan(Math.max(...unstarted.map((s) => s.t)));
  });

  it('treats bad progress values as 0 rather than crashing', () => {
    const slots = layoutTrack(field([Number.NaN, 0]));
    expect(slots).toHaveLength(2);
    for (const s of slots) expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
  });

  it('fits a very large tied field within one lap', () => {
    const keys = Array.from({ length: 40 }, (_, i) => `E-${i}`);
    const slots = layoutTrack(field(new Array(40).fill(0.5), keys));
    const ts = slots.map((s) => s.t);
    expect(Math.min(...ts)).toBeGreaterThanOrEqual(LINE_CLEARANCE - 1e-12);
    expect(Math.max(...ts)).toBeLessThanOrEqual(1 - LINE_CLEARANCE + 1e-12);
    expect(new Set(ts.map((t) => t.toFixed(6))).size).toBe(40);
    expect(SAME_LANE_GAP).toBe(2 * CROSS_LANE_GAP);
  });
});

describe('layoutTrack on the circuit, with number-plate chips', () => {
  const inCircuit = (b: Box) => b.x0 >= 0 && b.y0 >= 0 && b.x1 <= CIRCUIT_VIEW.width && b.y1 <= CIRCUIT_VIEW.height;
  const readableOnCircuit = (slots: CarSlot[]) => {
    for (const a of slots) {
      expect(inCircuit(labelBox(a)), `${a.key} chip in view`).toBe(true);
      for (const b of slots) {
        if (a === b) continue;
        expect(overlaps(labelBox(a), labelBox(b)), `${a.key} chip vs ${b.key} chip`).toBe(false);
        expect(overlaps(labelBox(a), carBox(b)), `${a.key} chip vs ${b.key} car`).toBe(false);
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.key} car vs ${b.key} car`).toBeGreaterThanOrEqual(18);
      }
    }
  };

  for (const [name, progress] of Object.entries(CASES)) {
    it(`keeps every car and chip readable: ${name}`, () => {
      readableOnCircuit(layoutTrack(field(progress), CIRCUIT, CHIP_LABEL));
    });
  }

  it('keeps ten tied cars on the grid readable', () => {
    const keys = Array.from({ length: 10 }, (_, i) => `PIT-${i + 10}`);
    readableOnCircuit(layoutTrack(field(new Array(10).fill(0), keys), CIRCUIT, CHIP_LABEL));
  });

  it('sizes labels as chips', () => {
    const [slot] = layoutTrack(field([0.5], ['PIT-3']), CIRCUIT, CHIP_LABEL);
    expect(slot!.labelW).toBeCloseTo(5 * CHIP_LABEL.charWidth + 2 * CHIP_LABEL.padX, 9);
    expect(slot!.labelH).toBe(CHIP_LABEL.height);
  });
});

describe('circuit', () => {
  it('starts on the main straight, with the outside below it', () => {
    const p = CIRCUIT.pointAt(0);
    const [x, y] = CIRCUIT_POINTS[0]!;
    expect(p.x).toBeCloseTo(x, 6);
    expect(p.y).toBeCloseTo(y, 6);
    expect(p.ny).toBeGreaterThan(0.9);
  });

  it('measures t by distance, so equal steps cover equal track', () => {
    const step = (t: number) => {
      const a = CIRCUIT.pointAt(t);
      const b = CIRCUIT.pointAt(t + 0.01);
      return Math.hypot(b.x - a.x, b.y - a.y);
    };
    // On straights a step is the full distance; in corners the chord is a little shorter.
    for (let t = 0; t < 1; t += 0.05) {
      expect(step(t)).toBeLessThanOrEqual(CIRCUIT.length * 0.01 + 1e-6);
      expect(step(t)).toBeGreaterThan(CIRCUIT.length * 0.01 * 0.8);
    }
  });

  it('wraps around a lap and keeps normals unit length and in view', () => {
    for (let t = 0; t <= 1; t += 0.01) {
      const p = CIRCUIT.pointAt(t);
      expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1, 6);
      expect(p.x > 0 && p.x < CIRCUIT_VIEW.width && p.y > 0 && p.y < CIRCUIT_VIEW.height).toBe(true);
    }
    expect(CIRCUIT.pointAt(1).x).toBeCloseTo(CIRCUIT.pointAt(0).x, 6);
  });

  it('draws a closed centre line and a pit lane', () => {
    expect(CIRCUIT.d.startsWith('M') && CIRCUIT.d.endsWith('Z')).toBe(true);
    expect(CIRCUIT.pitLane.startsWith('M')).toBe(true);
  });
});
