import { raceStartCutoff } from './forecast';
import type { CarTelemetry, Epic, WorkItem } from './types';

const DAY_MS = 86_400_000;

export interface TelemetryOptions {
  /** When the "race" (release) started. Items created after this count as scope churn. */
  raceStart: string;
  /** Target finish date for the release. */
  targetDate: string;
  now?: Date;
}

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));

/** Engine temp when assignees aren't in use: all open work started = this many points. */
export const WIP_SHARE_POINTS = 70;

/**
 * Where each signal turns a car amber ("watch") or red ("box"). A car takes the
 * worst of its signals. Exported so the UI colours each gauge by the same limits
 * the car state uses, and a gauge never contradicts its row.
 */
export const TELEMETRY_LIMITS = {
  tyreWear: { watch: 40, box: 70 },
  engineTemp: { watch: 55, box: 80 },
  /** Pace below `watch` is amber; below `box` is red once over 30% of the race has elapsed. */
  pace: { watch: 0.85, box: 0.6, boxAfterElapsed: 0.3 },
} as const;

/** Severity of one 0..100 gauge on its own limits. */
export function gaugeLevel(value: number, limits: { watch: number; box: number }): CarTelemetry['state'] {
  return value >= limits.box ? 'red' : value >= limits.watch ? 'amber' : 'green';
}

/** Where an epic's tyre wear comes from, in gauge points, before the 0..100 clamp. */
export interface TyreWearParts {
  blockers: number;
  reopens: number;
  scope: number;
}

/**
 * The tyre wear formula, split by cause so the garage can show what is wearing
 * the tyres: each blocker plus how long the oldest has sat (capped at two weeks),
 * each reopen, and the share of the epic added after the race started.
 */
export function tyreWearParts(x: { blockers: number; oldestBlockerDays: number; reopens: number; churnShare: number }): TyreWearParts {
  return {
    blockers: x.blockers * 12 + Math.min(x.oldestBlockerDays, 14) * 3,
    reopens: x.reopens * 6,
    scope: x.churnShare * 60,
  };
}

const sumParts = (p: TyreWearParts) => p.blockers + p.reopens + p.scope;

/**
 * Share of the race (start to target) gone by `now`, 0.01..1. The plan line: an
 * epic on plan has finished this share of its work, which is what pace 1.00 means.
 */
export function raceElapsedShare(raceStart: string, targetDate: string, now: Date): number {
  const start = new Date(raceStart).getTime();
  const target = new Date(targetDate).getTime();
  return clamp((now.getTime() - start) / Math.max(1, target - start), 0.01, 1);
}

/**
 * Turns raw Jira work items into per-epic "car" telemetry.
 *
 * Signals are deliberately team-level: engine temperature measures WIP pressure
 * and how concentrated the remaining work is, never who is "slow".
 */
export function computeCarTelemetry(
  epics: Epic[],
  items: WorkItem[],
  opts: TelemetryOptions,
): CarTelemetry[] {
  const now = opts.now ?? new Date();
  const start = raceStartCutoff(opts.raceStart);
  const elapsedShare = raceElapsedShare(opts.raceStart, opts.targetDate, now);
  // With one person (or nobody) assigned across all the open work, assignees aren't
  // how this team shares work, so "WIP per person" would just count the epic's WIP.
  const projectPeople = new Set(items.filter((i) => i.statusCategory !== 'done').map((i) => i.assigneeId).filter(Boolean));
  const assigneesInUse = projectPeople.size >= 2;

  return epics.map((epic) => {
    const own = items.filter((i) => i.epicKey === epic.key);
    const total = own.length;
    const done = own.filter((i) => i.statusCategory === 'done').length;
    const inProgress = own.filter((i) => i.statusCategory === 'in_progress').length;
    const progress = total === 0 ? 0 : done / total;

    // Pace: share completed vs share of time elapsed. 1.0 = exactly on pace.
    const pace = total === 0 ? 1 : progress / elapsedShare;

    // Tyre wear: aging blockers, reopens and scope added mid-race.
    const blocked = own.filter((i) => i.blockedSince && i.statusCategory !== 'done');
    const blockerAges = blocked.map((i) => (now.getTime() - new Date(i.blockedSince!).getTime()) / DAY_MS);
    const oldestBlockerDays = blockerAges.length ? Math.max(...blockerAges) : 0;
    const reopens = own.reduce((s, i) => s + i.reopenCount, 0);
    const addedSinceStart = own.filter((i) => new Date(i.created).getTime() > start).length;
    const churnShare = total === 0 ? 0 : addedSinceStart / total;
    const tyreWear = clamp(sumParts(tyreWearParts({ blockers: blocked.length, oldestBlockerDays, reopens, churnShare })));

    // Engine temp: WIP vs people working the epic, plus concentration of open work.
    const open = own.filter((i) => i.statusCategory !== 'done');
    const people = new Set(open.map((i) => i.assigneeId).filter(Boolean));
    const wipPerPerson = people.size === 0 ? 0 : inProgress / people.size;
    const perPerson = new Map<string, number>();
    for (const i of open) if (i.assigneeId) perPerson.set(i.assigneeId, (perPerson.get(i.assigneeId) ?? 0) + 1);
    const maxShare = open.length === 0 ? 0 : Math.max(0, ...perPerson.values()) / open.length;
    // Concentration only means something when there is someone to share the work with:
    // with one person (or nobody) on the open work, it would always read 100%.
    const concentration = open.length >= 4 && people.size >= 2 ? maxShare * 55 : 0;
    // Without assignees in use, WIP pressure is the share of the epic's open work already
    // started: everything started and little finishing is the same overheating, team-level.
    const wip = assigneesInUse ? wipPerPerson * 22 : open.length >= 3 ? (inProgress / open.length) * WIP_SHARE_POINTS : 0;
    const engineTemp = clamp(wip + concentration);

    const L = TELEMETRY_LIMITS;
    // An epic nobody has started yet is often just later in the plan: worth watching, not a box call.
    const started = done + inProgress > 0;
    const state: CarTelemetry['state'] =
      tyreWear >= L.tyreWear.box || engineTemp >= L.engineTemp.box || (started && pace < L.pace.box && elapsedShare > L.pace.boxAfterElapsed)
        ? 'red'
        : tyreWear >= L.tyreWear.watch || engineTemp >= L.engineTemp.watch || pace < L.pace.watch
          ? 'amber'
          : 'green';

    return {
      epicKey: epic.key,
      name: epic.summary,
      total,
      done,
      inProgress,
      progress,
      pace: Math.round(pace * 100) / 100,
      tyreWear: Math.round(tyreWear),
      engineTemp: Math.round(engineTemp),
      blockers: blocked.length,
      oldestBlockerDays: Math.round(oldestBlockerDays * 10) / 10,
      addedSinceStart,
      reopens,
      state,
    };
  });
}

/** Severity score used to rank risks for the radar and the agent. */
export function riskScore(car: CarTelemetry): number {
  const paceGap = Math.max(0, 1 - car.pace) * 100;
  return Math.round(car.tyreWear * 0.4 + car.engineTemp * 0.25 + paceGap * 0.35);
}
