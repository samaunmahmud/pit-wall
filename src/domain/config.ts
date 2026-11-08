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

export type ConfigField = 'raceStart' | 'targetDate' | 'throughputWeeks';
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
  };
}
