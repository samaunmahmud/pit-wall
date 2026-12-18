import { monteCarloForecast, toDatedForecast } from './forecast';
import { buildQualifying, pickCommitment, type ActiveSprint } from './qualifying';
import { generateRadioCalls, qualifyingRadioCall } from './radio';
import { assessRace, hasReliableForecast } from './readiness';
import { epicCutGains } from './strategy';
import { computeCarTelemetry, raceElapsedShare } from './telemetry';
import type { Epic, RaceConfig, RaceState, WorkItem } from './types';

export interface RaceInputs {
  config: RaceConfig;
  epics: Epic[];
  items: WorkItem[];
  /** Weekly completed counts over the throughput window, oldest first; a partial oldest week is scaled (weeklyThroughputSamples). */
  throughput: number[];
  weeklyScopeGrowth: number;
  /** The board's active sprint, if the project has one (qualifying prefers it to the setup number). */
  sprint?: ActiveSprint | null;
  now: Date;
  source: RaceState['source'];
  /** True when only the newest work items were loaded (a project too big for one load). */
  truncated?: boolean;
}

/**
 * Raw domain data -> the full RaceState the UI and agent see. Shared by the
 * live service and mock mode, so both always produce the same shape and notices.
 */
export function assembleRaceState(input: RaceInputs): RaceState {
  const { config, epics, items, throughput, weeklyScopeGrowth, now, source, sprint = null, truncated = false } = input;
  const notices = assessRace({ epics, items, throughput, truncated });
  const cars = computeCarTelemetry(epics, items, {
    raceStart: config.raceStart,
    targetDate: config.targetDate,
    now,
  });
  const remaining = items.filter((i) => i.statusCategory !== 'done').length;
  const forecast = toDatedForecast(
    monteCarloForecast({ weeklyThroughput: throughput, remaining, weeklyScopeGrowth }),
    now.toISOString(),
    config.targetDate,
  );
  const reliable = hasReliableForecast(notices);
  const qualifying = buildQualifying(
    pickCommitment(sprint, { items: config.commitmentItems, days: config.commitmentDays }, now),
    throughput,
  );
  const radio = generateRadioCalls(cars, forecast, now, { forecastReliable: reliable });
  const qualifyingCall = reliable ? qualifyingRadioCall(qualifying, now) : null;
  return {
    projectKey: config.projectKey,
    generatedAt: now.toISOString(),
    cars: cars.sort((a, b) => b.progress - a.progress),
    forecast,
    radio: qualifyingCall ? [...radio, qualifyingCall] : radio,
    notices,
    qualifying,
    cutGains: reliable
      ? epicCutGains({ items, weeklyThroughput: throughput, weeklyScopeGrowth, startDate: now.toISOString() }, cars.map((c) => c.epicKey))
      : [],
    plan: {
      raceStart: config.raceStart,
      targetDate: config.targetDate,
      targetAuto: config.targetAuto,
      elapsed: raceElapsedShare(config.raceStart, config.targetDate, now),
    },
    source,
  };
}
