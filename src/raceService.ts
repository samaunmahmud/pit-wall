import { throughputWindowWeeks, weeklyThroughputFrom } from './domain/forecast';
import { assembleRaceState } from './domain/race';
import { simulateStrategy } from './domain/strategy';
import { riskScore } from './domain/telemetry';
import type { RaceState, StrategyResult, StrategyScenario, WorkItem } from './domain/types';
import { fetchActiveSprint, fetchEpics, fetchWorkItems } from './jira/client';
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
  // The blocked rules live in the config, so it loads before the issues are mapped.
  const config = await getRaceConfig(projectKey);
  const [epics, items] = await Promise.all([
    fetchEpics(projectKey, as),
    fetchWorkItems(projectKey, as, { statuses: config.blockedStatuses, labels: config.blockedLabels }),
  ]);
  const now = new Date();
  const throughput = weeklyThroughputFrom(
    items.filter((i) => i.resolved).map((i) => i.resolved!),
    throughputWindowWeeks(items.map((i) => i.created), config.throughputWeeks, now),
    now,
  );
  return { config, epics, items, throughput, now };
}

export async function getRaceState(projectKey: string, as: Requester = 'user'): Promise<RaceState> {
  // The sprint doesn't depend on the race setup, so it loads alongside everything else.
  const [{ config, epics, items, throughput, now }, sprint] = await Promise.all([
    loadRace(projectKey, as),
    fetchActiveSprint(projectKey, as),
  ]);
  return assembleRaceState({
    config,
    epics,
    items,
    throughput,
    sprint,
    weeklyScopeGrowth: scopeGrowthPerWeek(items, 4, now) * 0.5,
    now,
    source: 'live',
  });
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
