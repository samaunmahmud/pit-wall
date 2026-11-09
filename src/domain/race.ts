import { monteCarloForecast, toDatedForecast } from './forecast';
import { generateRadioCalls } from './radio';
import { assessRace, hasReliableForecast } from './readiness';
import { computeCarTelemetry } from './telemetry';
import type { Epic, RaceConfig, RaceState, WorkItem } from './types';

export interface RaceInputs {
  config: RaceConfig;
  epics: Epic[];
  items: WorkItem[];
  /** Weekly completed counts over the throughput window, oldest first. */
  throughput: number[];
  weeklyScopeGrowth: number;
  now: Date;
  source: RaceState['source'];
}

/**
 * Raw domain data -> the full RaceState the UI and agent see. Shared by the
 * live service and mock mode, so both always produce the same shape and notices.
 */
export function assembleRaceState(input: RaceInputs): RaceState {
  const { config, epics, items, throughput, weeklyScopeGrowth, now, source } = input;
  const notices = assessRace({ epics, items, throughput });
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
  return {
    projectKey: config.projectKey,
    generatedAt: now.toISOString(),
    cars: cars.sort((a, b) => b.progress - a.progress),
    forecast,
    radio: generateRadioCalls(cars, forecast, now, { forecastReliable: hasReliableForecast(notices) }),
    notices,
    source,
  };
}
