import { DEFAULT_BLOCKED_RULES, cleanTerms, validateBlockedRules } from './blocked';
import type { RaceConfig } from './types';

/**
 * Race setup rules. Pure so the UI can validate as you type and the resolver
 * can re-validate on save with exactly the same logic.
 */

const DAY_MS = 86_400_000;
export const THROUGHPUT_WEEKS_MIN = 2;
export const THROUGHPUT_WEEKS_MAX = 52;
/** Matches the forecast horizon (monteCarloForecast maxWeeks). */
export const MAX_RACE_WEEKS = 104;
export const COMMITMENT_ITEMS_MAX = 999;
export const COMMITMENT_DAYS_MIN = 1;
export const COMMITMENT_DAYS_MAX = 56;
export const DEFAULT_COMMITMENT_DAYS = 14;

export type ConfigField =
  | 'raceStart'
  | 'targetDate'
  | 'throughputWeeks'
  | 'blockedStatuses'
  | 'blockedLabels'
  | 'commitmentItems'
  | 'commitmentDays';
export type ConfigErrors = Partial<Record<ConfigField, string>>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** An automatic race start never goes back further than this, however old the project. */
export const AUTO_RACE_START_MAX_WEEKS = 12;

/**
 * The automatic race start: the day of the project's first issue, but never more
 * than AUTO_RACE_START_MAX_WEEKS ago, so a years-old project doesn't start its race
 * years ago. Today when the project has no dated issues yet.
 */
export function autoRaceStart(createdDates: string[], now: Date = new Date()): string {
  let first = Number.POSITIVE_INFINITY;
  for (const iso of createdDates) {
    const t = Date.parse(iso);
    if (Number.isFinite(t) && t < first) first = t;
  }
  const earliest = now.getTime() - AUTO_RACE_START_MAX_WEEKS * 7 * DAY_MS;
  if (!Number.isFinite(first)) return isoDay(now.getTime());
  return isoDay(Math.min(now.getTime(), Math.max(first, earliest)));
}

/** The config with an automatic race start filled in from the project's issues; manual starts are kept. */
export function resolveRaceStart(config: RaceConfig, createdDates: string[], now: Date = new Date()): RaceConfig {
  return config.raceStartAuto ? { ...config, raceStart: autoRaceStart(createdDates, now) } : config;
}

/**
 * The setup a project starts with: an automatic race start (filled in from the
 * issues by initialRaceConfig; the date here is only a placeholder) and a target
 * six weeks out. Relative to `now`, so it must be stored once (ensureRaceConfig)
 * and never recomputed, or the target would roll forward a day every day.
 */
export function defaultRaceConfig(projectKey: string, now: Date = new Date()): RaceConfig {
  return {
    projectKey,
    raceStart: isoDay(now.getTime() - 28 * DAY_MS),
    raceStartAuto: true,
    targetDate: isoDay(now.getTime() + 42 * DAY_MS),
    targetAuto: true,
    throughputWeeks: 12,
    blockedStatuses: [...DEFAULT_BLOCKED_RULES.statuses],
    blockedLabels: [...DEFAULT_BLOCKED_RULES.labels],
    commitmentItems: null,
    commitmentDays: DEFAULT_COMMITMENT_DAYS,
  };
}

/** A new project's setup: the default, with the automatic race start worked out from its issues. */
export function initialRaceConfig(projectKey: string, createdDates: string[], now: Date = new Date()): RaceConfig {
  return resolveRaceStart(defaultRaceConfig(projectKey, now), createdDates, now);
}

/**
 * The setup to race with. A stored setup is used as stored: nothing in it is
 * recomputed, so the target and race start stay fixed day after day. Without one,
 * the initial setup is built and `created` says the caller must store it.
 */
export function ensureRaceConfig(
  stored: unknown,
  projectKey: string,
  createdDates: string[],
  now: Date = new Date(),
): { config: RaceConfig; created: boolean } {
  if (stored && typeof stored === 'object') return { config: normalizeRaceConfig(stored, projectKey, now), created: false };
  return { config: initialRaceConfig(projectKey, createdDates, now), created: true };
}

/** Null, or a number; anything else (a string from a form, undefined) becomes null. */
const nullableNumber = (v: unknown): number | null => (v === null || v === '' || v === undefined ? null : Number(v));

/**
 * Fills in anything a stored config is missing. Configs saved before a field
 * existed (e.g. the blocked rules) keep working with that field's default.
 */
export function normalizeRaceConfig(stored: unknown, projectKey: string, now: Date = new Date()): RaceConfig {
  const base = defaultRaceConfig(projectKey, now);
  if (!stored || typeof stored !== 'object') return base;
  const s = stored as Record<string, unknown>;
  return {
    projectKey,
    raceStart: isIsoDate(s.raceStart) ? s.raceStart : base.raceStart,
    // A setup saved before auto starts existed has a date someone chose: keep it manual.
    raceStartAuto: typeof s.raceStartAuto === 'boolean' ? s.raceStartAuto : !isIsoDate(s.raceStart),
    targetDate: isIsoDate(s.targetDate) ? s.targetDate : base.targetDate,
    // A stored target without the flag was saved from race setup: someone chose it.
    targetAuto: typeof s.targetAuto === 'boolean' ? s.targetAuto : !isIsoDate(s.targetDate),
    throughputWeeks: typeof s.throughputWeeks === 'number' ? s.throughputWeeks : base.throughputWeeks,
    blockedStatuses: Array.isArray(s.blockedStatuses) ? cleanTerms(s.blockedStatuses) : base.blockedStatuses,
    blockedLabels: Array.isArray(s.blockedLabels) ? cleanTerms(s.blockedLabels) : base.blockedLabels,
    commitmentItems: typeof s.commitmentItems === 'number' ? s.commitmentItems : base.commitmentItems,
    commitmentDays: typeof s.commitmentDays === 'number' ? s.commitmentDays : base.commitmentDays,
  };
}

/** Returns one message per invalid field; an empty object means valid. */
export function validateRaceConfig(c: Partial<RaceConfig>): ConfigErrors {
  const errors: ConfigErrors = {};
  if (!isIsoDate(c.raceStart)) errors.raceStart = 'Pick a valid start date.';
  if (!isIsoDate(c.targetDate)) errors.targetDate = 'Pick a valid target date.';
  if (!errors.raceStart && !errors.targetDate) {
    const weeks = (Date.parse(c.targetDate!) - Date.parse(c.raceStart!)) / (7 * DAY_MS);
    if (weeks <= 0) errors.targetDate = 'Target must be after the start date.';
    else if (weeks > MAX_RACE_WEEKS) errors.targetDate = `Races longer than ${MAX_RACE_WEEKS} weeks can't be forecast.`;
  }
  const w = c.throughputWeeks;
  if (typeof w !== 'number' || !Number.isInteger(w) || w < THROUGHPUT_WEEKS_MIN || w > THROUGHPUT_WEEKS_MAX) {
    errors.throughputWeeks = `Use a whole number of weeks from ${THROUGHPUT_WEEKS_MIN} to ${THROUGHPUT_WEEKS_MAX}.`;
  }
  const blocked = validateBlockedRules({ statuses: c.blockedStatuses ?? [], labels: c.blockedLabels ?? [] });
  if (blocked.statuses) errors.blockedStatuses = blocked.statuses;
  if (blocked.labels) errors.blockedLabels = blocked.labels;
  const items = c.commitmentItems ?? null;
  if (items !== null && (!Number.isInteger(items) || items < 1 || items > COMMITMENT_ITEMS_MAX)) {
    errors.commitmentItems = `Use a whole number from 1 to ${COMMITMENT_ITEMS_MAX}, or leave it empty.`;
  }
  const days = c.commitmentDays;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < COMMITMENT_DAYS_MIN || days > COMMITMENT_DAYS_MAX) {
    errors.commitmentDays = `Use a whole number of days from ${COMMITMENT_DAYS_MIN} to ${COMMITMENT_DAYS_MAX}.`;
  }
  return errors;
}

export const hasErrors = (e: ConfigErrors) => Object.keys(e).length > 0;

/**
 * Applies an untrusted patch to a config. Only known fields are copied and the
 * project key always comes from `base`, so a payload can't retarget another project.
 */
export function mergeRaceConfig(base: RaceConfig, patch: unknown): RaceConfig {
  const p = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  return {
    projectKey: base.projectKey,
    raceStart: typeof p.raceStart === 'string' ? p.raceStart : base.raceStart,
    raceStartAuto: typeof p.raceStartAuto === 'boolean' ? p.raceStartAuto : base.raceStartAuto,
    targetDate: typeof p.targetDate === 'string' ? p.targetDate : base.targetDate,
    // Picking a different date makes the target yours; saving the default untouched keeps it automatic.
    targetAuto: typeof p.targetDate === 'string' && p.targetDate !== base.targetDate ? false : base.targetAuto,
    throughputWeeks: p.throughputWeeks === undefined ? base.throughputWeeks : Number(p.throughputWeeks),
    blockedStatuses: Array.isArray(p.blockedStatuses) ? cleanTerms(p.blockedStatuses) : base.blockedStatuses,
    blockedLabels: Array.isArray(p.blockedLabels) ? cleanTerms(p.blockedLabels) : base.blockedLabels,
    commitmentItems: 'commitmentItems' in p ? nullableNumber(p.commitmentItems) : base.commitmentItems,
    commitmentDays: p.commitmentDays === undefined ? base.commitmentDays : Number(p.commitmentDays),
  };
}
