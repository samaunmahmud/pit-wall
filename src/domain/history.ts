import { computeCarTelemetry } from './telemetry';
import { trendWindow } from './trends';
import type { Epic, TelemetrySnapshot, WorkItem } from './types';

/**
 * Past days rebuilt from the work items themselves, so replay and trends work
 * on the first open of a fresh install instead of waiting two weeks for the
 * daily snapshot job. Jira tells us when each item was created and resolved;
 * that is enough to put every car where it stood on a given day.
 *
 * It is an approximation, and the stored snapshots always win where they exist:
 * an item resolved later counts as in progress on earlier days (we don't know
 * when it was started), and blockers only count from the day they began.
 */

const DAY_MS = 86_400_000;

/** The items as they stood at the end of `day` (UTC): created by then, done only if resolved by then. */
export function itemsAsOf(items: WorkItem[], dayEnd: number): WorkItem[] {
  const out: WorkItem[] = [];
  for (const i of items) {
    if (Date.parse(i.created) > dayEnd) continue;
    const resolvedBy = i.resolved !== null && Date.parse(i.resolved) <= dayEnd;
    if (i.statusCategory === 'done' && !resolvedBy) {
      out.push({ ...i, statusCategory: 'in_progress', statusName: 'In Progress', resolved: null, blockedSince: null });
      continue;
    }
    const blockedSince = i.blockedSince && Date.parse(i.blockedSince) <= dayEnd ? i.blockedSince : null;
    out.push(blockedSince === i.blockedSince ? i : { ...i, blockedSince });
  }
  return out;
}

export interface RebuildInput {
  projectKey: string;
  epics: Epic[];
  items: WorkItem[];
  raceStart: string;
  targetDate: string;
  now: Date;
  /** Days in the window, today included (today is the live frame, so it is never rebuilt). */
  days?: number;
}

/** One rebuilt snapshot per past day of the trend window, oldest first. Days before any work existed are skipped. */
export function rebuildSnapshots(input: RebuildInput): TelemetrySnapshot[] {
  const { projectKey, epics, items, raceStart, targetDate, now } = input;
  if (epics.length === 0 || items.length === 0) return [];
  const firstCreated = Math.min(...items.map((i) => Date.parse(i.created)));
  const days = trendWindow(now, input.days).slice(0, -1);
  const out: TelemetrySnapshot[] = [];
  for (const date of days) {
    const dayEnd = Date.parse(`${date}T23:59:59.999Z`);
    if (dayEnd < firstCreated) continue;
    const asOf = itemsAsOf(items, dayEnd);
    const cars = computeCarTelemetry(epics, asOf, { raceStart, targetDate, now: new Date(dayEnd) });
    const weekAgo = dayEnd - 7 * DAY_MS;
    out.push({
      date,
      projectKey,
      cars,
      remaining: asOf.filter((i) => i.statusCategory !== 'done').length,
      doneThisWeek: asOf.filter((i) => i.resolved && Date.parse(i.resolved) > weekAgo).length,
    });
  }
  return out;
}

/** Stored snapshots win; rebuilt days fill the gaps. Sorted by date. */
export function mergeSnapshots(stored: TelemetrySnapshot[], rebuilt: TelemetrySnapshot[]): TelemetrySnapshot[] {
  const byDate = new Map<string, TelemetrySnapshot>();
  for (const s of rebuilt) byDate.set(s.date, s);
  for (const s of stored) byDate.set(s.date, s);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
