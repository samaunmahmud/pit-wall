/**
 * Pure sprint planning for the demo seeder: which sprints to create, start or
 * close, and which issues go where. No network, no clock (callers pass `now`),
 * so it is unit-tested (test/seedSprints.test.mjs). seed-demo.mjs executes the
 * plans against Jira.
 *
 * The shape we keep the demo project in: exactly one ACTIVE sprint and at least
 * FUTURE_SPRINTS future sprints with planned dates, two weeks each, back to back.
 * Every function is idempotent over that shape: when it already holds, they plan
 * nothing.
 */

export const SPRINT_DAYS = 14;
export const FUTURE_SPRINTS = 2;
/** A fresh demo starts mid-sprint: begun a week ago, ends in a week. */
export const FRESH_SPRINT_ELAPSED_DAYS = 7;
/** Committed slightly above recent pace, so Qualifying has something to say. */
export const OVERCOMMIT = 1.15;
/** A real sprint always has some unstarted work, even when in-progress items already fill it. */
export const MIN_SPRINT_TODO = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The same instant shifted by whole days. */
export const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);

/** 09:00 UTC on the date's calendar day, so sprint boundaries look planned, not random. */
export function atNine(date) {
  const d = new Date(date);
  d.setUTCHours(9, 0, 0, 0);
  return d;
}

/** Mon–Fri days from `from` (exclusive) up to and including `to`'s day. */
export function workdaysBetween(from, to) {
  let n = 0;
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  let d = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()) + DAY_MS;
  for (; d <= end; d += DAY_MS) {
    const wd = new Date(d).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

export const sprintName = (projectKey, n) => `${projectKey} Sprint ${n}`;

/** "PIT Sprint 4" -> 4, also Jira's default "SCRUM Sprint 1" -> 1; null otherwise. */
export function sprintNumber(name) {
  const m = /\bsprint\s+(\d+)\s*$/i.exec(name ?? '');
  return m ? Number(m[1]) : null;
}

const iso = (d) => d.toISOString();
const byState = (sprints, state) => sprints.filter((s) => (s.state ?? '').toLowerCase() === state);

/**
 * Bring the board to the demo shape. `sprints` are the board's sprints as the
 * agile API lists them (board order). Returns ordered steps:
 *   { type: 'create', name, startDate, endDate, start?: true }
 *   { type: 'start', id, name, startDate, endDate }   (future -> active)
 *   { type: 'update', id, startDate, endDate }        (plan a future sprint's dates)
 * plus `warnings` for shapes we refuse to touch.
 */
export function planSprintSetup(sprints, projectKey, now) {
  const steps = [];
  const warnings = [];
  const active = byState(sprints, 'active');
  const future = byState(sprints, 'future');

  if (active.length > 1) {
    warnings.push(`${active.length} active sprints on the board; leaving sprints alone.`);
    return { steps, warnings };
  }

  let next = Math.max(0, ...sprints.map((s) => sprintNumber(s.name) ?? 0)) + 1;
  let activeEnd;

  if (active.length === 1) {
    const end = Date.parse(active[0].endDate ?? '');
    if (!Number.isFinite(end)) {
      warnings.push(`Active sprint "${active[0].name}" has no end date; leaving sprints alone.`);
      return { steps, warnings };
    }
    activeEnd = new Date(end);
  } else {
    const startDate = atNine(addDays(now, -FRESH_SPRINT_ELAPSED_DAYS));
    activeEnd = addDays(startDate, SPRINT_DAYS);
    const reuse = future.shift();
    if (reuse) {
      // Reuse an existing future sprint (e.g. the empty one Jira makes with the project).
      const n = sprintNumber(reuse.name);
      const name = n !== null && reuse.name.startsWith(`${projectKey} `) ? reuse.name : sprintName(projectKey, n ?? next++);
      steps.push({ type: 'start', id: reuse.id, name, startDate: iso(startDate), endDate: iso(activeEnd) });
    } else {
      steps.push({ type: 'create', name: sprintName(projectKey, next++), startDate: iso(startDate), endDate: iso(activeEnd), start: true });
    }
  }

  // Future sprints follow back to back. Keep the dates someone already planned.
  let cursor = activeEnd;
  for (const s of future) {
    const planned = Number.isFinite(Date.parse(s.startDate ?? '')) && Number.isFinite(Date.parse(s.endDate ?? ''));
    const start = cursor;
    const end = addDays(start, SPRINT_DAYS);
    if (planned) cursor = new Date(Date.parse(s.endDate));
    else {
      steps.push({ type: 'update', id: s.id, startDate: iso(start), endDate: iso(end) });
      cursor = end;
    }
  }
  for (let i = future.length; i < FUTURE_SPRINTS; i++) {
    const end = addDays(cursor, SPRINT_DAYS);
    steps.push({ type: 'create', name: sprintName(projectKey, next++), startDate: iso(cursor), endDate: iso(end) });
    cursor = end;
  }
  return { steps, warnings };
}

/**
 * End-of-sprint handover, run by the daily tick. When the active sprint's end
 * date has passed: close it, start the first future sprint now (keeping its
 * planned end if that is still ahead), and carry the unfinished issues over.
 * Null when nothing is due. planSprintSetup afterwards tops the future sprints up.
 */
export function planRollover(sprints, now) {
  const active = byState(sprints, 'active');
  if (active.length !== 1) return null;
  const current = active[0];
  const end = Date.parse(current.endDate ?? '');
  if (!Number.isFinite(end) || end > now.getTime()) return null;

  const startDate = now;
  const next = byState(sprints, 'future')[0];
  const plannedEnd = Date.parse(next?.endDate ?? '');
  // At least a week left, or it isn't much of a sprint: fall back to a full one.
  const endDate =
    Number.isFinite(plannedEnd) && plannedEnd >= addDays(now, 7).getTime() ? new Date(plannedEnd) : addDays(atNine(now), SPRINT_DAYS);
  return {
    closeId: current.id,
    closeName: current.name,
    // No future sprint (shouldn't happen once set up): the executor creates one.
    startId: next?.id ?? null,
    startName: next?.name ?? null,
    startDate: iso(startDate),
    endDate: iso(endDate),
  };
}

/** Recent pace in items per workday from the issues done over the last 14 days (10 workdays). */
export function dailyThroughput(doneLast14Days) {
  const rate = doneLast14Days / 10;
  return rate > 0 ? rate : 1.5; // Brand new project: a modest default rather than zero.
}

/** How many to-do items a future sprint gets: about a sprint's worth, the second one lighter. */
export function futureSprintSize(throughput, index) {
  const full = Math.max(3, Math.round(throughput * 10));
  return index === 0 ? full : Math.max(2, Math.round(full / 2));
}

/**
 * Initial sprint contents for a fresh setup (all inputs are issue keys in
 * priority order). Active sprint: what was finished this past week, everything
 * in progress, and enough to-do work to land just above recent pace for the
 * days left (and never fewer than MIN_SPRINT_TODO to-do items). Future sprints: the next to-do items. Anything else stays in the backlog.
 */
export function planSprintScope({ doneThisSprint, inProgress, todo, throughput, workdaysLeft, futureCount = FUTURE_SPRINTS }) {
  const target = Math.max(inProgress.length, Math.ceil(throughput * workdaysLeft * OVERCOMMIT));
  const pulled = Math.min(todo.length, Math.max(MIN_SPRINT_TODO, target - inProgress.length));
  const active = [...doneThisSprint, ...inProgress, ...todo.slice(0, pulled)];
  let rest = todo.slice(pulled);
  const future = [];
  for (let i = 0; i < futureCount; i++) {
    const n = futureSprintSize(throughput, i);
    future.push(rest.slice(0, n));
    rest = rest.slice(n);
  }
  return { active, future, backlog: rest };
}

/** To-do items the tick should start first: the active sprint's own work, then the rest. */
export function orderForStart(todoKeys, activeSprintKeys) {
  const inSprint = new Set(activeSprintKeys);
  return [...todoKeys.filter((k) => inSprint.has(k)), ...todoKeys.filter((k) => !inSprint.has(k))];
}

/** Split keys into batches the agile API accepts (max 50 per move). */
export function batches(keys, size = 50) {
  const out = [];
  for (let i = 0; i < keys.length; i += size) out.push(keys.slice(i, i + size));
  return out;
}
