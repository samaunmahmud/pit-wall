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
  const start = new Date(opts.raceStart).getTime();
  const target = new Date(opts.targetDate).getTime();
  const elapsedShare = clamp((now.getTime() - start) / Math.max(1, target - start), 0.01, 1);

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
    const tyreWear = clamp(
      blocked.length * 12 + Math.min(oldestBlockerDays, 14) * 3 + reopens * 6 + churnShare * 60,
    );

    // Engine temp: WIP vs people working the epic, plus concentration of open work.
    const open = own.filter((i) => i.statusCategory !== 'done');
    const people = new Set(open.map((i) => i.assigneeId).filter(Boolean));
    const wipPerPerson = people.size === 0 ? 0 : inProgress / people.size;
    const perPerson = new Map<string, number>();
    for (const i of open) if (i.assigneeId) perPerson.set(i.assigneeId, (perPerson.get(i.assigneeId) ?? 0) + 1);
    const maxShare = open.length === 0 ? 0 : Math.max(0, ...perPerson.values()) / open.length;
    const engineTemp = clamp(wipPerPerson * 22 + (open.length >= 4 ? maxShare * 55 : 0));

    const state: CarTelemetry['state'] =
      tyreWear >= 70 || engineTemp >= 80 || (pace < 0.6 && elapsedShare > 0.3)
        ? 'red'
        : tyreWear >= 40 || engineTemp >= 55 || pace < 0.85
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
      state,
    };
  });
}

/** Severity score used to rank risks for the radar and the agent. */
export function riskScore(car: CarTelemetry): number {
  const paceGap = Math.max(0, 1 - car.pace) * 100;
  return Math.round(car.tyreWear * 0.4 + car.engineTemp * 0.25 + paceGap * 0.35);
}
