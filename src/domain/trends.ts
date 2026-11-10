import type { CarTelemetry, TelemetrySnapshot } from './types';

/**
 * Per-epic telemetry history from the daily snapshots, for sparklines and
 * "tyre wear rising" cues. Pure: the resolver and mock mode both feed it.
 */

export const TREND_DAYS = 14;
/** Tyre-wear change (points out of 100) that counts as a real move, not noise. */
export const TYRE_TREND_THRESHOLD = 10;
/** How many points back the direction compares against. */
const LOOKBACK = 3;

export type TrendDirection = 'rising' | 'falling' | 'steady';

export interface TrendPoint {
  date: string; // YYYY-MM-DD
  progress: number;
  pace: number;
  tyreWear: number;
  engineTemp: number;
}

export interface CarTrend {
  epicKey: string;
  /** Oldest first, one per day at most. */
  points: TrendPoint[];
  tyreDirection: TrendDirection;
  /** Tyre-wear change over the lookback, in points. 0 with fewer than 2 points. */
  tyreDelta: number;
  /** Calendar days the delta spans (snapshots can skip days). */
  tyreSpanDays: number;
}

export type RaceTrends = Record<string, CarTrend>;

const DAY_MS = 86_400_000;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The calendar days (UTC) the trend window covers, oldest first, ending today. */
export function trendWindow(now: Date, days = TREND_DAYS): string[] {
  return Array.from({ length: days }, (_, i) => isoDay(new Date(now.getTime() - (days - 1 - i) * DAY_MS)));
}

const toPoint = (date: string, c: CarTelemetry): TrendPoint => ({
  date,
  progress: c.progress,
  pace: c.pace,
  tyreWear: c.tyreWear,
  engineTemp: c.engineTemp,
});

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

export function tyreTrend(points: TrendPoint[]): { direction: TrendDirection; delta: number; spanDays: number } {
  if (points.length < 2) return { direction: 'steady', delta: 0, spanDays: 0 };
  const last = points.at(-1)!;
  const base = points[Math.max(0, points.length - 1 - LOOKBACK)]!;
  const delta = Math.round(last.tyreWear - base.tyreWear);
  const direction = delta >= TYRE_TREND_THRESHOLD ? 'rising' : delta <= -TYRE_TREND_THRESHOLD ? 'falling' : 'steady';
  return { direction, delta, spanDays: dayNumber(last.date) - dayNumber(base.date) };
}

/**
 * Builds one trend per current car. Snapshots outside the window or for epics
 * no longer on track are ignored; the live telemetry is today's point and wins
 * over a snapshot taken earlier today.
 */
export function buildTrends(
  snapshots: TelemetrySnapshot[],
  cars: CarTelemetry[],
  now: Date,
  days = TREND_DAYS,
): RaceTrends {
  const window = new Set(trendWindow(now, days));
  const today = isoDay(now);
  const byEpic = new Map<string, Map<string, TrendPoint>>(cars.map((c) => [c.epicKey, new Map()]));

  for (const snap of snapshots) {
    if (!window.has(snap.date) || snap.date === today) continue;
    for (const car of snap.cars ?? []) {
      byEpic.get(car.epicKey)?.set(snap.date, toPoint(snap.date, car));
    }
  }

  const out: RaceTrends = {};
  for (const car of cars) {
    const series = byEpic.get(car.epicKey)!;
    series.set(today, toPoint(today, car));
    const points = [...series.values()].sort((a, b) => a.date.localeCompare(b.date));
    const { direction, delta, spanDays } = tyreTrend(points);
    out[car.epicKey] = { epicKey: car.epicKey, points, tyreDirection: direction, tyreDelta: delta, tyreSpanDays: spanDays };
  }
  return out;
}

/** Screen-reader and tooltip text, so the arrow never carries meaning by colour alone. */
export function describeTyreTrend(t: CarTrend): string {
  if (t.points.length < 2) return 'No tyre history yet';
  const days = t.tyreSpanDays;
  const span = `${days} day${days === 1 ? '' : 's'}`;
  if (t.tyreDirection === 'rising') return `Tyre wear up ${t.tyreDelta} in ${span}`;
  if (t.tyreDirection === 'falling') return `Tyre wear down ${-t.tyreDelta} in ${span}`;
  return `Tyre wear steady over ${span}`;
}
