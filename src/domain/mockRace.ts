import { createRng, monteCarloForecast, toDatedForecast, weeklyThroughputFrom } from './forecast';
import { generateRadioCalls } from './radio';
import type { StrategyContext } from './strategy';
import { computeCarTelemetry } from './telemetry';
import type { Epic, RaceConfig, RaceState, WorkItem } from './types';

/**
 * Deterministic fake race for local UI development (outside Jira) and tests.
 * Mirrors the shape of real data so the UI never needs a separate code path.
 */
const EPICS: Array<[string, string, number, number]> = [
  // key, name, items, completion bias
  ['PIT-1', 'Payments API v2', 28, 0.7],
  ['PIT-2', 'SSO & Auth', 22, 0.35],
  ['PIT-3', 'Mobile checkout', 30, 0.5],
  ['PIT-4', 'Fraud signals', 18, 0.25],
  ['PIT-5', 'Merchant dashboard', 24, 0.6],
  ['PIT-6', 'Observability', 14, 0.85],
];

export function buildMockData(now = new Date(), seed = 11) {
  const rng = createRng(seed);
  const DAY = 86_400_000;
  const raceStart = new Date(now.getTime() - 35 * DAY);
  const epics: Epic[] = EPICS.map(([key, summary]) => ({ key, summary }));
  const items: WorkItem[] = [];
  const people = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
  let n = 100;

  for (const [epicKey, , count, bias] of EPICS) {
    for (let i = 0; i < count; i++) {
      const lateAdd = rng() < 0.18;
      const created = new Date(raceStart.getTime() + (lateAdd ? rng() * 30 : -rng() * 10) * DAY);
      const r = rng();
      const statusCategory = r < bias ? 'done' : r < bias + 0.2 ? 'in_progress' : 'todo';
      const resolved =
        statusCategory === 'done'
          ? new Date(Math.min(now.getTime(), created.getTime() + (3 + rng() * 40) * DAY)).toISOString()
          : null;
      const blocked = statusCategory !== 'done' && rng() < (epicKey === 'PIT-2' || epicKey === 'PIT-4' ? 0.3 : 0.06);
      items.push({
        key: `PIT-${++n}`,
        summary: `Work item ${n - 100}`,
        epicKey,
        statusCategory,
        statusName: blocked ? 'Blocked' : statusCategory === 'done' ? 'Done' : statusCategory === 'in_progress' ? 'In Progress' : 'To Do',
        created: created.toISOString(),
        resolved,
        blockedSince: blocked ? new Date(now.getTime() - (1 + rng() * 9) * DAY).toISOString() : null,
        reopenCount: rng() < 0.07 ? 1 : 0,
        assigneeId: statusCategory === 'todo' && rng() < 0.4 ? null : people[Math.floor(rng() * people.length)]!,
      });
    }
  }
  return { epics, items, raceStart: raceStart.toISOString(), targetDate: new Date(now.getTime() + 35 * DAY).toISOString() };
}

const MOCK_SCOPE_GROWTH = 1.5;

/** The setup the mock race starts with, before anything is edited. */
export function mockRaceConfig(now = new Date()): RaceConfig {
  const { raceStart, targetDate } = buildMockData(now);
  return { projectKey: 'PIT', raceStart: raceStart.slice(0, 10), targetDate: targetDate.slice(0, 10), throughputWeeks: 12 };
}

function mockInputs(now: Date, config?: RaceConfig) {
  const data = buildMockData(now);
  const cfg = config ?? mockRaceConfig(now);
  const throughput = weeklyThroughputFrom(
    data.items.filter((i) => i.resolved).map((i) => i.resolved!),
    cfg.throughputWeeks,
    now,
  );
  return { ...data, cfg, throughput };
}

/** Same work items every time; the config only changes dates and the throughput window. */
export function buildMockRace(now = new Date(), config?: RaceConfig): RaceState {
  const { epics, items, cfg, throughput } = mockInputs(now, config);
  const cars = computeCarTelemetry(epics, items, { raceStart: cfg.raceStart, targetDate: cfg.targetDate, now });
  const remaining = items.filter((i) => i.statusCategory !== 'done').length;
  const forecast = toDatedForecast(
    monteCarloForecast({ weeklyThroughput: throughput, remaining, weeklyScopeGrowth: MOCK_SCOPE_GROWTH }),
    now.toISOString(),
    cfg.targetDate,
  );
  return {
    projectKey: cfg.projectKey,
    generatedAt: now.toISOString(),
    cars: cars.sort((a, b) => b.progress - a.progress),
    forecast,
    radio: generateRadioCalls(cars, forecast, now),
    source: 'mock',
  };
}

export function mockStrategyContext(now = new Date(), config?: RaceConfig): StrategyContext {
  const { items, cfg, throughput } = mockInputs(now, config);
  return {
    items,
    weeklyThroughput: throughput,
    weeklyScopeGrowth: MOCK_SCOPE_GROWTH,
    startDate: now.toISOString(),
    targetDate: cfg.targetDate,
  };
}
