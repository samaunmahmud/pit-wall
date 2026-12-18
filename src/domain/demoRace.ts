import { defaultRaceConfig } from './config';
import { weeklyScopeGrowth, weeklyThroughputSamples } from './forecast';
import { rebuildSnapshots } from './history';
import type { ActiveSprint } from './qualifying';
import { assembleRaceState } from './race';
import type { StrategyContext } from './strategy';
import type { Epic, RaceConfig, RaceState, TelemetrySnapshot, WorkItem } from './types';

/**
 * The demo race: a hand-built, deterministic release that runs the whole app on
 * a site with no usable Jira data (a judge's fresh site, a new project). Every
 * number still comes from the real engine; only the work items are invented.
 *
 * The story: six weeks into a twelve-week release, the date is roughly a coin
 * flip. One epic (Checkout redesign) has stalled: blockers that have sat for a
 * week, scope added mid-race, reopened work. Boxing it saves the date.
 *
 * Keys use the DEMO project prefix, which the write paths treat as demo-only:
 * nothing with that prefix is ever written to Jira.
 */

export const DEMO_PROJECT = 'DEMO';
export const DEMO_NOTE = 'Demo data: built-in example release, not your Jira project.';

const DAY = 86_400_000;
const RACE_WEEKS_DONE = 6;
const RACE_WEEKS_LEFT = 6;

interface EpicPlan {
  n: number;
  name: string;
  total: number;
  done: number;
  inProgress: number;
  blocked: number;
  /** Items added after the race started (all still open). */
  late: number;
  reopens: number;
  /** Last race week (0-based) this epic closed anything in; earlier = stalled. */
  lastActiveWeek: number;
}

const PLAN: EpicPlan[] = [
  { n: 1, name: 'Checkout redesign', total: 38, done: 8, inProgress: 6, blocked: 4, late: 14, reopens: 3, lastActiveWeek: 2 },
  { n: 2, name: 'Payments API v2', total: 24, done: 18, inProgress: 3, blocked: 0, late: 2, reopens: 0, lastActiveWeek: 5 },
  { n: 3, name: 'Onboarding flow', total: 19, done: 12, inProgress: 3, blocked: 0, late: 1, reopens: 0, lastActiveWeek: 5 },
  { n: 4, name: 'Search relevance', total: 13, done: 8, inProgress: 3, blocked: 1, late: 3, reopens: 1, lastActiveWeek: 5 },
  { n: 5, name: 'Notifications', total: 14, done: 13, inProgress: 1, blocked: 0, late: 0, reopens: 0, lastActiveWeek: 5 },
  { n: 6, name: 'Admin reporting', total: 16, done: 7, inProgress: 2, blocked: 0, late: 1, reopens: 0, lastActiveWeek: 5 },
];

/** Items closed in each race week, oldest first: a steady team. */
const WEEKLY_DONE = [7, 14, 8, 15, 9, 13];

/** Opaque team-member ids. Never displayed; they only feed the team-level WIP signal. */
const TEAM = ['demo-a', 'demo-b', 'demo-c', 'demo-d', 'demo-e', 'demo-f'];

const startOfDay = (t: number) => Math.floor(t / DAY) * DAY;
const iso = (t: number) => new Date(t).toISOString();

export const demoEpicKey = (n: number) => `${DEMO_PROJECT}-${n}`;

/** Race start (six weeks ago) and target (six weeks from today), as dates. */
export function demoDates(now: Date) {
  const today = startOfDay(now.getTime());
  return {
    raceStart: iso(today - RACE_WEEKS_DONE * 7 * DAY).slice(0, 10),
    targetDate: iso(today + RACE_WEEKS_LEFT * 7 * DAY).slice(0, 10),
  };
}

/**
 * Spreads the done items over the race weeks: each week fills its quota by taking
 * turns between the epics still active that week, so stalled epics stop moving.
 */
function resolvedTimes(raceStart: number): Map<number, number[]> {
  const left = new Map(PLAN.map((p) => [p.n, p.done]));
  const out = new Map<number, number[]>(PLAN.map((p) => [p.n, []]));
  WEEKLY_DONE.forEach((quota, week) => {
    let filled = 0;
    let turn = 0;
    while (filled < quota) {
      const open = PLAN.filter((p) => week <= p.lastActiveWeek && left.get(p.n)! > 0);
      if (open.length === 0) break;
      const p = open[turn % open.length]!;
      const slot = (filled + 0.5) / quota;
      out.get(p.n)!.push(raceStart + (week * 7 + 0.5 + slot * 6) * DAY);
      left.set(p.n, left.get(p.n)! - 1);
      filled++;
      turn++;
    }
  });
  return out;
}

export function buildDemoData(now = new Date()) {
  const { raceStart, targetDate } = demoDates(now);
  const start = Date.parse(`${raceStart}T00:00:00Z`);
  const today = startOfDay(now.getTime());
  const epics: Epic[] = PLAN.map((p) => ({ key: demoEpicKey(p.n), summary: p.name }));
  const resolved = resolvedTimes(start);
  const items: WorkItem[] = [];
  let seq = 100;
  let person = 0;

  for (const p of PLAN) {
    const times = resolved.get(p.n)!;
    for (let i = 0; i < p.total; i++) {
      const key = `${DEMO_PROJECT}-${++seq}`;
      const isDone = i < p.done;
      const isInProgress = !isDone && i < p.done + p.inProgress;
      const openIndex = i - p.done;
      const isBlocked = !isDone && openIndex < p.blocked;
      const isLate = i >= p.total - p.late;
      // The starting backlog was filed in the days before the start; late scope spread over the race.
      const created = isLate
        ? start + (3 + ((i * 7) % (RACE_WEEKS_DONE * 7 - 5))) * DAY
        : start - (1 + (i % 5)) * DAY;
      const resolvedAt = isDone ? times[i] ?? start + DAY : null;
      items.push({
        key,
        summary: `${p.name}: task ${i + 1}`,
        epicKey: demoEpicKey(p.n),
        statusCategory: isDone ? 'done' : isInProgress || isBlocked ? 'in_progress' : 'todo',
        statusName: isDone ? 'Done' : isBlocked ? 'Blocked' : isInProgress ? 'In Progress' : 'To Do',
        created: iso(created),
        resolved: resolvedAt === null ? null : iso(Math.max(resolvedAt, created + DAY)),
        blockedSince: isBlocked ? iso(today - (6 + openIndex * 2) * DAY) : null,
        reopenCount: i < p.reopens ? 1 : 0,
        assigneeId: isDone || isInProgress || isBlocked ? TEAM[person++ % TEAM.length]! : null,
      });
    }
  }
  return { epics, items, raceStart, targetDate };
}

/** The demo's setup, labelled with the project it is shown in. */
export function demoRaceConfig(projectKey: string, now = new Date()): RaceConfig {
  const { raceStart, targetDate } = demoDates(now);
  return {
    ...defaultRaceConfig(projectKey, now),
    raceStart,
    raceStartAuto: false,
    targetDate,
    targetAuto: false,
    throughputWeeks: RACE_WEEKS_DONE,
  };
}

/** A two-week sprint nine days in, a little over-committed: the story qualifying tells. */
export function demoSprint(now = new Date()): ActiveSprint {
  return { name: 'Demo sprint 4', endDate: iso(startOfDay(now.getTime()) + 5 * DAY), total: 22, done: 13 };
}

/**
 * The demo runs on today at noon UTC, whatever the time: the forecast buckets
 * weeks from "now", so a clock time would make the story shift during the day.
 */
export const demoClock = (now: Date) => new Date(startOfDay(now.getTime()) + 12 * 3_600_000);

function demoInputs(projectKey: string, at: Date) {
  const now = demoClock(at);
  const { epics, items } = buildDemoData(now);
  const config = demoRaceConfig(projectKey, now);
  const throughput = weeklyThroughputSamples(
    items.filter((i) => i.resolved).map((i) => i.resolved!),
    items.map((i) => i.created),
    config.throughputWeeks,
    now,
  );
  const growth = weeklyScopeGrowth(items.map((i) => i.created), config.raceStart, config.throughputWeeks, now);
  return { epics, items, config, throughput, growth, now };
}

export function buildDemoRace(projectKey: string, at = new Date()): RaceState {
  const { epics, items, config, throughput, growth, now } = demoInputs(projectKey, at);
  return assembleRaceState({
    config,
    epics,
    items,
    throughput,
    sprint: demoSprint(now),
    weeklyScopeGrowth: growth,
    now,
    source: 'demo',
  });
}

export function demoStrategyContext(projectKey: string, at = new Date()): StrategyContext {
  const { items, config, throughput, growth, now } = demoInputs(projectKey, at);
  return { items, weeklyThroughput: throughput, weeklyScopeGrowth: growth, startDate: now.toISOString(), targetDate: config.targetDate };
}

/** Two weeks of history for replay and trends, rebuilt from the demo items like a fresh live install. */
export function demoSnapshots(projectKey: string, at = new Date()): TelemetrySnapshot[] {
  const { epics, items, config, now } = demoInputs(projectKey, at);
  return rebuildSnapshots({ projectKey, epics, items, raceStart: config.raceStart, targetDate: config.targetDate, now });
}

/** True for issue keys in the demo's own project: those are never written to Jira. */
export const isDemoIssueKey = (key: unknown) => typeof key === 'string' && key.trim().toUpperCase().startsWith(`${DEMO_PROJECT}-`);
