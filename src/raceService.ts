import { monteCarloForecast, toDatedForecast, weeklyThroughputFrom } from './domain/forecast';
import { generateRadioCalls } from './domain/radio';
import { simulateStrategy } from './domain/strategy';
import { computeCarTelemetry, riskScore } from './domain/telemetry';
import type { RaceState, StrategyResult, StrategyScenario, WorkItem } from './domain/types';
import { fetchEpics, fetchWorkItems } from './jira/client';
import { getRaceConfig } from './storage/snapshots';

/**
 * Orchestration: Jira -> domain -> RaceState. The single entry point used by the
 * UI resolvers, the Rovo actions and the scheduled snapshot.
 */

type Requester = 'app' | 'user';

function scopeGrowthPerWeek(items: WorkItem[], weeks: number, now = new Date()): number {
  const since = now.getTime() - weeks * 7 * 86_400_000;
  const created = items.filter((i) => new Date(i.created).getTime() >= since).length;
  return created / Math.max(1, weeks);
}

export async function loadRace(projectKey: string, as: Requester = 'user') {
  const [config, epics, items] = await Promise.all([
    getRaceConfig(projectKey),
    fetchEpics(projectKey, as),
    fetchWorkItems(projectKey, as),
  ]);
  const now = new Date();
  const throughput = weeklyThroughputFrom(
    items.filter((i) => i.resolved).map((i) => i.resolved!),
    config.throughputWeeks,
    now,
  );
  return { config, epics, items, throughput, now };
}

export async function getRaceState(projectKey: string, as: Requester = 'user'): Promise<RaceState> {
  const { config, epics, items, throughput, now } = await loadRace(projectKey, as);
  const cars = computeCarTelemetry(epics, items, {
    raceStart: config.raceStart,
    targetDate: config.targetDate,
    now,
  });
  const remaining = items.filter((i) => i.statusCategory !== 'done').length;
  const forecast = toDatedForecast(
    monteCarloForecast({
      weeklyThroughput: throughput,
      remaining,
      weeklyScopeGrowth: scopeGrowthPerWeek(items, 4, now) * 0.5,
    }),
    now.toISOString(),
    config.targetDate,
  );
  return {
    projectKey,
    generatedAt: now.toISOString(),
    cars: cars.sort((a, b) => b.progress - a.progress),
    forecast,
    radio: generateRadioCalls(cars, forecast, now),
    source: 'live',
  };
}

export async function getRiskRadar(projectKey: string, as: Requester = 'user') {
  const state = await getRaceState(projectKey, as);
  return [...state.cars]
    .map((c) => ({ ...c, riskScore: riskScore(c) }))
    .sort((a, b) => b.riskScore - a.riskScore);
}

export async function runStrategy(
  projectKey: string,
  scenario: StrategyScenario,
  as: Requester = 'user',
): Promise<StrategyResult> {
  const { config, items, throughput, now } = await loadRace(projectKey, as);
  return simulateStrategy(
    {
      items,
      weeklyThroughput: throughput,
      weeklyScopeGrowth: scopeGrowthPerWeek(items, 4, now) * 0.5,
      startDate: now.toISOString(),
      targetDate: config.targetDate,
    },
    scenario,
  );
}
