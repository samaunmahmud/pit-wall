import { defaultRaceConfig } from './config';
import { createRng, weeklyThroughputSamples } from './forecast';
import type { ActiveSprint } from './qualifying';
import { assembleRaceState } from './race';
import type { StrategyContext } from './strategy';
import type { CarTelemetry, Epic, RaceConfig, RaceState, TelemetrySnapshot, WorkItem } from './types';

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

/**
 * Scope per week in each scenario. `no_finish` adds work faster than the team
 * closes it, like the live PIT seed did before scope growth ignored the backlog,
 * so the "no finish in sight" state can be designed locally.
 */
const mockScopeGrowth = (scenario: MockDataScenario, throughput: number[]) =>
  scenario === 'no_finish' ? Math.max(4, 2 * Math.max(0, ...throughput)) : MOCK_SCOPE_GROWTH;

/**
 * Data situations the UI must handle, reproducible locally with `?scenario=` in
 * mock mode. Failure scenarios (no access, Jira down) live in the UI's api layer.
 */
export const MOCK_DATA_SCENARIOS = [
  'normal',
  'no_epics',
  'no_work',
  'no_history',
  'thin_history',
  'finished',
  'clustered',
  'no_sprint',
  'no_finish',
  'big_project',
] as const;
export type MockDataScenario = (typeof MOCK_DATA_SCENARIOS)[number];

function applyScenario(data: ReturnType<typeof buildMockData>, scenario: MockDataScenario, now: Date) {
  const DAY = 86_400_000;
  const { epics, items } = data;
  switch (scenario) {
    case 'no_epics':
      return { ...data, epics: [], items: [] };
    case 'no_work':
      return { ...data, items: [] };
    case 'no_history':
      return {
        ...data,
        items: items.map((i): WorkItem =>
          i.statusCategory === 'done' ? { ...i, statusCategory: 'todo', statusName: 'To Do', resolved: null } : i,
        ),
      };
    case 'thin_history':
      // Everything that's done was closed in the last few days: one active week.
      return {
        ...data,
        items: items.map((i) => (i.resolved ? { ...i, resolved: new Date(now.getTime() - 2 * DAY).toISOString() } : i)),
      };
    case 'finished':
      return {
        ...data,
        items: items.map((i): WorkItem => ({
          ...i,
          statusCategory: 'done',
          statusName: 'Done',
          resolved: i.resolved ?? new Date(now.getTime() - 3 * DAY).toISOString(),
          blockedSince: null,
        })),
      };
    case 'clustered': {
      // Three bunches on track: three cars tied at 50%, two near 25%, one alone near 75%.
      const share: Record<string, number> = { 'PIT-1': 0.5, 'PIT-2': 0.5, 'PIT-3': 0.5, 'PIT-4': 0.25, 'PIT-5': 0.25, 'PIT-6': 0.75 };
      const seen = new Map<string, number>();
      const counts = new Map<string, number>();
      for (const i of items) counts.set(i.epicKey!, (counts.get(i.epicKey!) ?? 0) + 1);
      return {
        ...data,
        items: items.map((i, n): WorkItem => {
          const k = i.epicKey!;
          const idx = seen.get(k) ?? 0;
          seen.set(k, idx + 1);
          const done = idx < Math.round(share[k]! * counts.get(k)!);
          return done
            ? { ...i, statusCategory: 'done', statusName: 'Done', blockedSince: null, resolved: i.resolved ?? new Date(now.getTime() - ((n % 6) + 1) * 7 * DAY).toISOString() }
            : { ...i, statusCategory: i.statusCategory === 'done' ? 'todo' : i.statusCategory, statusName: i.statusCategory === 'done' ? 'To Do' : i.statusName, resolved: null };
        }),
      };
    }
    default:
      return { ...data, epics, items };
  }
}

/** The setup the mock race starts with, before anything is edited. */
export function mockRaceConfig(now = new Date()): RaceConfig {
  const { raceStart, targetDate } = buildMockData(now);
  return {
    ...defaultRaceConfig('PIT', now),
    raceStart: raceStart.slice(0, 10),
    // The mock tells a story around a chosen start; "Use auto" in race setup shows the other mode.
    raceStartAuto: false,
    targetDate: targetDate.slice(0, 10),
    throughputWeeks: 12,
    // Only used when there's no sprint (`?scenario=no_sprint`), to show the fallback.
    commitmentItems: 12,
  };
}

/** Scenarios where the board has no active sprint, so qualifying falls back to race setup. */
const NO_SPRINT_SCENARIOS: readonly MockDataScenario[] = ['no_epics', 'no_work', 'no_sprint'];

/**
 * A two-week sprint, 8 days in: the work closed during it plus a slice of what's
 * still open. Sized to be over-committed against the mock throughput, which is
 * the story qualifying exists to tell.
 */
export function mockSprint(items: WorkItem[], now: Date, scenario: MockDataScenario): ActiveSprint | null {
  if (NO_SPRINT_SCENARIOS.includes(scenario)) return null;
  const DAY = 86_400_000;
  const start = now.getTime() - 8 * DAY;
  const done = Math.min(6, items.filter((i) => i.resolved && Date.parse(i.resolved) >= start).length);
  const open = Math.min(10, items.filter((i) => i.statusCategory !== 'done').length);
  return {
    name: 'PIT Sprint 7',
    endDate: new Date(now.getTime() + 6 * DAY).toISOString(),
    total: done + open,
    done,
  };
}

function mockInputs(now: Date, config?: RaceConfig, scenario: MockDataScenario = 'normal') {
  const data = applyScenario(buildMockData(now), scenario, now);
  const cfg = config ?? mockRaceConfig(now);
  const throughput = weeklyThroughputSamples(
    data.items.filter((i) => i.resolved).map((i) => i.resolved!),
    data.items.map((i) => i.created),
    cfg.throughputWeeks,
    now,
  );
  return { ...data, cfg, throughput };
}

/** Same work items every time; the config only changes dates and the throughput window. */
export function buildMockRace(now = new Date(), config?: RaceConfig, scenario: MockDataScenario = 'normal'): RaceState {
  const { epics, items, cfg, throughput } = mockInputs(now, config, scenario);
  return assembleRaceState({
    config: cfg,
    epics,
    items,
    throughput,
    sprint: mockSprint(items, now, scenario),
    weeklyScopeGrowth: mockScopeGrowth(scenario, throughput),
    now,
    source: 'mock',
    // Same race, flagged as cut at the load limit, to show the notice.
    truncated: scenario === 'big_project',
  });
}

export function mockStrategyContext(now = new Date(), config?: RaceConfig, scenario: MockDataScenario = 'normal'): StrategyContext {
  const { items, cfg, throughput } = mockInputs(now, config, scenario);
  return {
    items,
    weeklyThroughput: throughput,
    weeklyScopeGrowth: mockScopeGrowth(scenario, throughput),
    startDate: now.toISOString(),
    targetDate: cfg.targetDate,
  };
}

/** Mock scenarios with no daily history to draw (the race has barely started or is empty). */
const NO_SNAPSHOT_SCENARIOS: readonly MockDataScenario[] = ['no_epics', 'no_work', 'no_history'];

/**
 * Two weeks of fake daily snapshots that walk back from the current cars, so
 * sparklines and trend arrows can be designed locally. Deterministic per car;
 * the troubled epics (PIT-2, PIT-4) wear their tyres fast, the rest drift.
 * One day is missing, as happens when the scheduled job skips a run.
 */
export function buildMockSnapshots(
  cars: CarTelemetry[],
  now = new Date(),
  scenario: MockDataScenario = 'normal',
): TelemetrySnapshot[] {
  if (NO_SNAPSHOT_SCENARIOS.includes(scenario)) return [];
  const DAY = 86_400_000;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // Points of tyre wear gained per day: the story the trend arrows should tell.
  const slopeFor = (c: CarTelemetry) => (c.tyreWear >= 60 ? 4.5 : c.tyreWear >= 35 ? 2 : -0.8);
  const out: TelemetrySnapshot[] = [];
  for (let back = 13; back >= 1; back--) {
    if (back === 6) continue;
    const date = new Date(now.getTime() - back * DAY).toISOString().slice(0, 10);
    const snapCars = cars.map((c, idx): CarTelemetry => {
      const rng = createRng(1000 + idx * 37 + back);
      const wobble = (rng() - 0.5) * 6;
      return {
        ...c,
        progress: clamp(c.progress - back * (0.012 + idx * 0.002), 0, 1),
        pace: clamp(c.pace + (rng() - 0.5) * 0.12 + slopeFor(c) * back * 0.01, 0, 3),
        tyreWear: Math.round(clamp(c.tyreWear - slopeFor(c) * back + wobble, 0, 100)),
        engineTemp: Math.round(clamp(c.engineTemp + (rng() - 0.5) * 10, 0, 100)),
      };
    });
    out.push({ date, projectKey: 'PIT', cars: snapCars, remaining: 0, doneThisWeek: 0 });
  }
  return out;
}
