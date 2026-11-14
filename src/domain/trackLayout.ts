/**
 * Where each car sits on the circuit. Pure geometry, no React, so it can be tested.
 *
 * Cars are placed by progress (0 = on the start line, 1 = a full lap). Cars that tie
 * or nearly tie would sit on top of each other, so we lay them out like a starting
 * grid: alternating outer and inner lanes, with a small gap along the track. The order
 * around the track never changes, and a car is only moved as far as it needs to be.
 */

import type { PathPoint, TrackPath } from './circuit';

export interface TrackGeometry {
  cx: number;
  cy: number;
  /** Radii of the track centre line. */
  rx: number;
  ry: number;
}

/** Laid out against this viewBox. Leaves room above the track for the START / FINISH label. */
export const TRACK_VIEW = { width: 600, height: 360 } as const;
export const TRACK_GEOMETRY: TrackGeometry = { cx: 300, cy: 185, rx: 230, ry: 120 };

export const CAR_RADIUS = 9;
/** Distance from the centre line to the outer and inner lanes. */
export const LANE_OFFSET = 9;
/** Cars closer than this share a grid and get split into lanes (fraction of a lap). */
export const SAME_LANE_GAP = 0.05;
/** Gap between neighbours in opposite lanes: half the same-lane gap, so every other car is SAME_LANE_GAP apart. */
export const CROSS_LANE_GAP = SAME_LANE_GAP / 2;
/**
 * Cars never sit on the line itself. Unstarted cars line up just after it,
 * finished cars park just before it, so the two groups can't meet across the line.
 */
export const LINE_CLEARANCE = SAME_LANE_GAP / 2;
/** Extra track distance between same-lane chips on a measured path, in viewBox units. */
const CHIP_MARGIN = 24;

const LABEL_CHAR_WIDTH = 6.4; // 10px bold monospace, slightly generous
const LABEL_HEIGHT = 12;
const LABEL_GAP = 4;

/** +1 outer lane, -1 inner lane, 0 centre line (a car with no close neighbours). */
export type Lane = -1 | 0 | 1;

export interface CarSlot {
  key: string;
  /** Displayed position as a fraction of a lap (may differ slightly from progress). */
  t: number;
  lane: Lane;
  x: number;
  y: number;
  /** Centre of the label: place with text-anchor middle and dominant-baseline central. */
  labelX: number;
  labelY: number;
  /** Label size used for the layout (chip-sized when the caller asked for chips). */
  labelW: number;
  labelH: number;
}

/** Label sizing: plain text by default, or a padded chip around it. */
export interface LabelStyle {
  charWidth: number;
  padX: number;
  height: number;
}

export const TEXT_LABEL: LabelStyle = { charWidth: LABEL_CHAR_WIDTH, padX: 0, height: LABEL_HEIGHT };
/** Number-plate chip: 13-unit bold text (scaled with the circuit), padding either side plus the status edge. */
export const CHIP_LABEL: LabelStyle = { charWidth: 7.6, padX: 8, height: 21 };

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Point on the centre line plus the outward unit normal, for a lap fraction t. */
function pointAt(t: number, g: TrackGeometry | TrackPath): PathPoint {
  if ('pointAt' in g) return g.pointAt(t);
  const a = -Math.PI / 2 + t * Math.PI * 2; // 0 is the top of the track, clockwise
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const nx = cos / g.rx;
  const ny = sin / g.ry;
  const len = Math.hypot(nx, ny);
  return { x: g.cx + g.rx * cos, y: g.cy + g.ry * sin, nx: nx / len, ny: ny / len };
}

export const labelSize = (text: string, style: LabelStyle = TEXT_LABEL) => ({
  w: text.length * style.charWidth + style.padX * 2,
  h: style.height,
});

export function labelBox(slot: CarSlot): Box {
  const w = slot.labelW;
  const h = slot.labelH;
  return { x0: slot.labelX - w / 2, y0: slot.labelY - h / 2, x1: slot.labelX + w / 2, y1: slot.labelY + h / 2 };
}

export function carBox(slot: CarSlot): Box {
  return { x0: slot.x - CAR_RADIUS, y0: slot.y - CAR_RADIUS, x1: slot.x + CAR_RADIUS, y1: slot.y + CAR_RADIUS };
}

/**
 * Places cars around the track.
 *
 * @param cars in timing-tower order (leader first). For exact ties, the car higher
 *   in the tower is placed further ahead, so the track always agrees with the tower.
 */
export function layoutTrack(
  cars: ReadonlyArray<{ key: string; progress: number }>,
  g: TrackGeometry | TrackPath = TRACK_GEOMETRY,
  label: LabelStyle = TEXT_LABEL,
): CarSlot[] {
  if (cars.length === 0) return [];
  // On a measured path, wide chips need more room than the default gap: a car in the
  // same lane is at least one chip (plus a margin) further along the track.
  const widest = Math.max(...cars.map((c) => labelSize(c.key, label).w));
  const sameGap = 'length' in g ? Math.max(SAME_LANE_GAP, (widest + CHIP_MARGIN) / g.length) : SAME_LANE_GAP;
  const crossGap = sameGap / 2;
  const lo = sameGap / 2;
  const hi = 1 - lo;
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

  // Trailing car first. Ties: lower in the tower = further back.
  const order = cars
    .map((c, towerIndex) => ({ key: c.key, p: clamp(Number.isFinite(c.progress) ? c.progress : 0, lo, hi), towerIndex }))
    .sort((a, b) => a.p - b.p || b.towerIndex - a.towerIndex);

  // Grids: runs of cars each closer than the same-lane gap to the one ahead.
  const gridId: number[] = [0];
  for (let i = 1; i < order.length; i++) {
    gridId.push(order[i]!.p - order[i - 1]!.p < sameGap ? gridId[i - 1]! : gridId[i - 1]! + 1);
  }
  const gridSize = new Map<number, number>();
  for (const id of gridId) gridSize.set(id, (gridSize.get(id) ?? 0) + 1);

  // Lanes alternate within a grid, with the grid's leader on the outside (pole).
  const lanes: Lane[] = new Array(order.length).fill(0);
  for (let i = order.length - 1, rank = 0; i >= 0; i--) {
    if (i < order.length - 1 && gridId[i] !== gridId[i + 1]) rank = 0;
    if (gridSize.get(gridId[i]!)! > 1) lanes[i] = rank % 2 === 0 ? 1 : -1;
    rank++;
  }

  // Minimum gap from car i-1 to car i. Shrunk evenly if a huge field can't fit in one lap.
  const steps = order.map((_, i) => (i === 0 ? 0 : gridId[i] === gridId[i - 1] ? crossGap : sameGap));
  const needed = steps.reduce((s, x) => s + x, 0);
  const scale = needed > hi - lo ? (hi - lo) / needed : 1;

  // Merge overlapping blocks: each block is a run of cars at minimum spacing, placed
  // as close to the cars' real progress as it can be (least-squares: mean offset).
  type Block = { first: number; last: number; offsets: number[]; start: number };
  const place = (b: Block) => {
    const mean = b.offsets.reduce((s, off, j) => s + (order[b.first + j]!.p - off), 0) / b.offsets.length;
    b.start = clamp(mean, lo, hi - b.offsets.at(-1)!);
  };
  const blocks: Block[] = [];
  for (let i = 0; i < order.length; i++) {
    let block: Block = { first: i, last: i, offsets: [0], start: 0 };
    place(block);
    while (blocks.length > 0) {
      const prev = blocks.at(-1)!;
      const gap = steps[block.first]! * scale;
      if (prev.start + prev.offsets.at(-1)! + gap <= block.start + 1e-12) break;
      blocks.pop();
      const base = prev.offsets.at(-1)! + gap;
      block = { first: prev.first, last: block.last, offsets: [...prev.offsets, ...block.offsets.map((o) => o + base)], start: 0 };
      place(block);
    }
    blocks.push(block);
  }

  const slots: CarSlot[] = [];
  /** Unit direction each label was pushed out in, for the nudge pass below. */
  const push: Array<{ x: number; y: number }> = [];
  for (const b of blocks) {
    b.offsets.forEach((off, j) => {
      const i = b.first + j;
      const t = b.start + off;
      const lane = lanes[i]!;
      const pt = pointAt(t, g);
      const x = pt.x + pt.nx * LANE_OFFSET * lane;
      const y = pt.y + pt.ny * LANE_OFFSET * lane;
      // Inner-lane labels go inside the track, everything else outside.
      const dir = lane === -1 ? -1 : 1;
      push.push({ x: pt.nx * dir, y: pt.ny * dir });
      const { w, h } = labelSize(order[i]!.key, label);
      const reach = CAR_RADIUS + LABEL_GAP + (Math.abs(pt.nx) * w + Math.abs(pt.ny) * h) / 2;
      slots.push({
        key: order[i]!.key,
        t,
        lane,
        x,
        y,
        labelX: x + pt.nx * dir * reach,
        labelY: y + pt.ny * dir * reach,
        labelW: w,
        labelH: h,
      });
    });
  }
  if ('length' in g) nudgeApart(slots, push);
  return slots;
}

const NUDGE_STEP = 2;
const NUDGE_ROUNDS = 40;
/** Same 1px breathing room on each side that the readability tests use. */
const NUDGE_MARGIN = 1;

const touching = (a: Box, b: Box) =>
  a.x0 - NUDGE_MARGIN < b.x1 + NUDGE_MARGIN && b.x0 - NUDGE_MARGIN < a.x1 + NUDGE_MARGIN &&
  a.y0 - NUDGE_MARGIN < b.y1 + NUDGE_MARGIN && b.y0 - NUDGE_MARGIN < a.y1 + NUDGE_MARGIN;

/**
 * On a free-form path, tight curves can still squeeze two labels together on the
 * inside of a bend. Slide the later one (further round the lap) a little further out
 * from its car until nothing touches. Cars never move; only their labels do.
 */
function nudgeApart(slots: CarSlot[], push: Array<{ x: number; y: number }>) {
  for (let round = 0; round < NUDGE_ROUNDS; round++) {
    let moved = false;
    for (let i = 0; i < slots.length; i++) {
      for (let j = 0; j < slots.length; j++) {
        if (i === j) continue;
        const a = slots[i]!;
        const b = slots[j]!;
        const clash = (i < j && touching(labelBox(a), labelBox(b))) || touching(labelBox(b), carBox(a));
        if (!clash) continue;
        b.labelX += push[j]!.x * NUDGE_STEP;
        b.labelY += push[j]!.y * NUDGE_STEP;
        moved = true;
      }
    }
    if (!moved) return;
  }
}
