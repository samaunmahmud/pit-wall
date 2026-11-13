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

/** Used until a project has a saved setup: a 10-week race, 4 weeks in. */
export function defaultRaceConfig(projectKey: string, now: Date = new Date()): RaceConfig {
  return {
    projectKey,
    raceStart: isoDay(now.getTime() - 28 * DAY_MS),
    targetDate: isoDay(now.getTime() + 42 * DAY_MS),
    throughputWeeks: 12,
    blockedStatuses: [...DEFAULT_BLOCKED_RULES.statuses],
    blockedLabels: [...DEFAULT_BLOCKED_RULES.labels],
    commitmentItems: null,
    commitmentDays: DEFAULT_COMMITMENT_DAYS,
  };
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
    targetDate: isIsoDate(s.targetDate) ? s.targetDate : base.targetDate,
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
    targetDate: typeof p.targetDate === 'string' ? p.targetDate : base.targetDate,
    throughputWeeks: p.throughputWeeks === undefined ? base.throughputWeeks : Number(p.throughputWeeks),
    blockedStatuses: Array.isArray(p.blockedStatuses) ? cleanTerms(p.blockedStatuses) : base.blockedStatuses,
    blockedLabels: Array.isArray(p.blockedLabels) ? cleanTerms(p.blockedLabels) : base.blockedLabels,
    commitmentItems: 'commitmentItems' in p ? nullableNumber(p.commitmentItems) : base.commitmentItems,
    commitmentDays: p.commitmentDays === undefined ? base.commitmentDays : Number(p.commitmentDays),
  };
}
