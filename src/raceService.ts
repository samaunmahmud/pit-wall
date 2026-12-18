import { weeklyScopeGrowth, weeklyThroughputSamples } from './domain/forecast';
import { ensureRaceConfig, normalizeRaceConfig } from './domain/config';
import { assembleRaceState } from './domain/race';
import { simulateStrategy, type StrategyContext } from './domain/strategy';
import { findStrategy, struggling, type OptimiserResult } from './domain/optimiser';
import { computeCarTelemetry, riskScore } from './domain/telemetry';
import type { RaceState, StrategyResult, StrategyScenario, TelemetrySnapshot, WorkItem } from './domain/types';
import { fetchActiveSprint, fetchEpics, fetchWorkItems } from './jira/client';
import { buildDemoRace, demoSnapshots, demoStrategyContext, DEMO_PROJECT } from './domain/demoRace';
import { mergeSnapshots, rebuildSnapshots } from './domain/history';
import { getDemoMode, getRecentSnapshots, getStoredRaceConfig, saveRaceConfig } from './storage/snapshots';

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
  const stored = await getStoredRaceConfig(projectKey);
  const rules = normalizeRaceConfig(stored, projectKey);
  const [epics, { items, truncated }] = await Promise.all([
    fetchEpics(projectKey, as),
    fetchWorkItems(projectKey, as, { statuses: rules.blockedStatuses, labels: rules.blockedLabels }),
  ]);
  const now = new Date();
  // First load of a project: store its setup now, so the default target and the
  // automatic start stay fixed from today on instead of rolling with the calendar.
  const { config, created } = ensureRaceConfig(stored, projectKey, items.map((i) => i.created), now);
  if (created) {
    await saveRaceConfig(config).then(
      () => console.log(`Race setup ${projectKey}: stored the default (target ${config.targetDate}, start ${config.raceStart})`),
      (err) => console.error(`Race setup ${projectKey}: storing the default failed`, err),
    );
  }
  const throughput = weeklyThroughputSamples(
    items.filter((i) => i.resolved).map((i) => i.resolved!),
    items.map((i) => i.created),
    config.throughputWeeks,
    now,
  );
  return { config, epics, items, throughput, now, truncated };
}

/**
 * True when this project shows the demo race: the DEMO project itself, or a
 * project someone switched to demo mode. Only ever for people (as 'user'): the
 * scheduled snapshot runs as the app and always reads real Jira data.
 */
export async function isDemo(projectKey: string, as: Requester = 'user'): Promise<boolean> {
  if (as !== 'user') return false;
  if (projectKey === DEMO_PROJECT) return true;
  return getDemoMode(projectKey).catch((err) => {
    console.error(`Demo flag ${projectKey}: read failed, using live data`, err);
    return false;
  });
}

export async function getRaceState(projectKey: string, as: Requester = 'user'): Promise<RaceState> {
  if (await isDemo(projectKey, as)) return buildDemoRace(projectKey);
  // The sprint doesn't depend on the race setup, so it loads alongside everything else.
  const [{ config, epics, items, throughput, now, truncated }, sprint] = await Promise.all([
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
    truncated,
  });
}

export async function getRiskRadar(projectKey: string, as: Requester = 'user') {
  const state = await getRaceState(projectKey, as);
  return [...state.cars]
    .map((c) => ({ ...c, riskScore: riskScore(c) }))
    .sort((a, b) => b.riskScore - a.riskScore);
}

/** The inputs every strategy call simulates from: the demo race, or the project's live work. */
export async function strategyContext(projectKey: string, as: Requester = 'user'): Promise<StrategyContext> {
  if (await isDemo(projectKey, as)) return demoStrategyContext(projectKey);
  const { config, items, throughput, now } = await loadRace(projectKey, as);
  return {
    items,
    weeklyThroughput: throughput,
    weeklyScopeGrowth: scopeGrowth(items, config.raceStart, config.throughputWeeks, now),
    startDate: now.toISOString(),
    targetDate: config.targetDate,
  };
}

export async function runStrategy(
  projectKey: string,
  scenario: StrategyScenario,
  as: Requester = 'user',
): Promise<StrategyResult> {
  return simulateStrategy(await strategyContext(projectKey, as), scenario);
}

/** The cheapest strategy call that makes the target date likely (domain/optimiser). */
export async function findRaceStrategy(projectKey: string, as: Requester = 'user'): Promise<OptimiserResult> {
  if (await isDemo(projectKey, as)) {
    return findStrategy(demoStrategyContext(projectKey), struggling(buildDemoRace(projectKey).cars));
  }
  const { config, epics, items, throughput, now } = await loadRace(projectKey, as);
  const cars = computeCarTelemetry(epics, items, { raceStart: config.raceStart, targetDate: config.targetDate, now });
  return findStrategy(
    {
      items,
      weeklyThroughput: throughput,
      weeklyScopeGrowth: scopeGrowth(items, config.raceStart, config.throughputWeeks, now),
      startDate: now.toISOString(),
      targetDate: config.targetDate,
    },
    struggling(cars),
  );
}

/** Stored snapshot days that make rebuilding the rest from Jira not worth a second load. */
const HISTORY_COVERED_DAYS = 10;

/**
 * Two weeks of daily telemetry for trends and replay. Stored snapshots win; days
 * without one are rebuilt from the issues' created and resolved dates, so a fresh
 * install replays its recent history on the first open.
 */
export async function getHistory(projectKey: string): Promise<TelemetrySnapshot[]> {
  if (await isDemo(projectKey)) return demoSnapshots(projectKey);
  const stored = await getRecentSnapshots(projectKey);
  // A project the daily job has covered needs no second pass over Jira (the slow part on big projects).
  if (stored.length >= HISTORY_COVERED_DAYS) return stored;
  const race = await loadRace(projectKey);
  const rebuilt = rebuildSnapshots({
    projectKey,
    epics: race.epics,
    items: race.items,
    raceStart: race.config.raceStart,
    targetDate: race.config.targetDate,
    now: race.now,
  });
  return mergeSnapshots(stored, rebuilt);
}
