import { raceElapsedShare } from './telemetry';
import { isoDay, trendWindow, TREND_DAYS } from './trends';
import { generateRadioCalls } from './radio';
import type { CarTelemetry, DatedForecast, RacePlan, RadioCall, TelemetrySnapshot } from './types';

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

const SEVERITY = { green: 0, amber: 1, red: 2 } as const;

/** A radio call from the replay: raised on the day an epic's state got worse. */
export interface ReplayCall extends RadioCall {
  /** Index of the frame it was raised on. */
  frame: number;
}

/**
 * The radio as it would have sounded during the replay: on the day an epic turns
 * amber or red, the call the engineer makes about it (the same rule-based words
 * as the live radio, from that day's telemetry). Oldest first. The first frame
 * sets the scene: anything already struggling then gets its call on day one.
 */
export function replayRadio(frames: ReplayFrame[]): ReplayCall[] {
  const out: ReplayCall[] = [];
  const unreliable = { forecastReliable: false };
  frames.forEach((frame, i) => {
    const before = new Map((frames[i - 1]?.cars ?? []).map((c) => [c.epicKey, c.state]));
    const worse = frame.cars.filter((c) => SEVERITY[c.state] > SEVERITY[before.get(c.epicKey) ?? 'green']);
    if (worse.length === 0) return;
    const day = new Date(`${frame.date}T12:00:00Z`);
    // The forecast is not replayed (no history of it), so only epic calls: pass a stub.
    for (const call of generateRadioCalls(worse, STUB_FORECAST, day, unreliable)) {
      out.push({ ...call, id: `replay-${frame.date}-${call.epicKey}`, createdAt: day.toISOString(), frame: i });
    }
  });
  return out;
}

const STUB_FORECAST = {
  trials: 0, p50Weeks: 0, p85Weeks: 0, p95Weeks: 0, p50Days: 0, p85Days: 0, p95Days: 0,
  histogram: {}, dayHistogram: {}, dnfRate: 0, horizonWeeks: 0, meanWeeklyThroughput: 0, weeklyScopeGrowth: 0,
  startDate: '', p50Date: null, p85Date: null, p95Date: null, finishInSight: false,
} satisfies DatedForecast;
