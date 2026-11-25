import { raceElapsedShare } from './telemetry';
import { isoDay, trendWindow, TREND_DAYS } from './trends';
import type { CarTelemetry, RacePlan, TelemetrySnapshot } from './types';

/**
 * Race replay: the circuit as it stood on each day of the trend window, built
 * from the daily snapshots, ending on today's live telemetry. Pure, so the UI
 * just steps through the frames.
 */

export interface ReplayFrame {
  date: string; // YYYY-MM-DD
  /** Same epics in the same order as the live cars, so the circuit can glide between frames. */
  cars: CarTelemetry[];
  /** Where the plan (ghost) car was that day, when the race has a plan. */
  elapsed?: number;
  /** The last frame is the live race, not a snapshot. */
  live: boolean;
}

/**
 * One frame per snapshot day in the window (oldest first), then today. An epic that
 * isn't in a day's snapshot (created later) sits on the grid at 0% that day. Fewer
 * than two frames means there's nothing to replay, so the result is empty.
 */
export function replayFrames(
  snapshots: TelemetrySnapshot[],
  live: CarTelemetry[],
  now: Date,
  plan?: Pick<RacePlan, 'raceStart' | 'targetDate' | 'elapsed'>,
  days = TREND_DAYS,
): ReplayFrame[] {
  const window = new Set(trendWindow(now, days));
  const today = isoDay(now);
  const byDate = new Map<string, TelemetrySnapshot>();
  for (const s of snapshots) if (window.has(s.date) && s.date !== today) byDate.set(s.date, s);

  const elapsedOn = (date: string) =>
    plan ? raceElapsedShare(plan.raceStart, plan.targetDate, new Date(`${date}T12:00:00Z`)) : undefined;

  const frames: ReplayFrame[] = [...byDate.keys()].sort().map((date) => {
    const seen = new Map((byDate.get(date)!.cars ?? []).map((c) => [c.epicKey, c]));
    return {
      date,
      cars: live.map((c) => seen.get(c.epicKey) ?? { ...c, progress: 0, done: 0, inProgress: 0, state: 'green' as const }),
      elapsed: elapsedOn(date),
      live: false,
    };
  });
  if (frames.length === 0) return [];
  frames.push({ date: today, cars: live, elapsed: plan?.elapsed, live: true });
  return frames;
}
