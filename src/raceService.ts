import { throughputWindowWeeks, weeklyScopeGrowth, weeklyThroughputFrom } from './domain/forecast';
import { resolveRaceStart } from './domain/config';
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

function scopeGrowth(items: WorkItem[], raceStart: string, windowWeeks: number, now: Date): number {
  return weeklyScopeGrowth(items.map((i) => i.created), raceStart, windowWeeks, now);
}

export async function loadRace(projectKey: string, as: Requester = 'user') {
  // The blocked rules live in the config, so it loads before the issues are mapped.
  const stored = await getRaceConfig(projectKey);
  const [epics, items] = await Promise.all([
    fetchEpics(projectKey, as),
    fetchWorkItems(projectKey, as, { statuses: stored.blockedStatuses, labels: stored.blockedLabels }),
  ]);
  const now = new Date();
  const config = resolveRaceStart(stored, items.map((i) => i.created), now);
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
    weeklyScopeGrowth: scopeGrowth(items, config.raceStart, config.throughputWeeks, now),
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
      weeklyScopeGrowth: scopeGrowth(items, config.raceStart, config.throughputWeeks, now),
      startDate: now.toISOString(),
      targetDate: config.targetDate,
    },
    scenario,
  );
}
