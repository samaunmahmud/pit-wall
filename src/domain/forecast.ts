import { longDate } from './format';
import type { DatedForecast, ForecastInput, ForecastResult } from './types';

/** Small, fast, seedable PRNG (mulberry32) so forecasts are reproducible in tests and demos. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rounds x up or down at random in proportion to its fractional part, so averages are preserved. */
export function stochasticRound(x: number, rng: () => number): number {
  const floor = Math.floor(x);
  return floor + (rng() < x - floor ? 1 : 0);
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx]!;
}

/** Default seed for every forecast, so the race view, strategy calls and cut gains agree. */
export const FORECAST_SEED = 42;

/**
 * Monte Carlo throughput forecast.
 *
 * Each trial replays the future week by week, sampling a historical week's
 * throughput (with replacement) and adding expected scope growth, until the
 * remaining work hits zero. The distribution of "weeks to finish" across
 * trials gives honest P50/P85/P95 answers instead of a single fake date.
 */
export function monteCarloForecast(input: ForecastInput): ForecastResult {
  const trials = input.trials ?? 10_000;
  const maxWeeks = input.maxWeeks ?? 104;
  const growth = Math.max(0, input.weeklyScopeGrowth ?? 0);
  const capacity = Math.max(0, input.capacityFactor ?? 1);
  const samples = input.weeklyThroughput.filter((n) => Number.isFinite(n) && n >= 0);
  const rng = createRng(input.seed ?? FORECAST_SEED);

  const histogram: Record<number, number> = {};
  const outcomes: number[] = [];
  let dnf = 0;

  const meanWeeklyThroughput = samples.length ? (samples.reduce((a, b) => a + b, 0) / samples.length) * capacity : 0;
  const inputs = { horizonWeeks: maxWeeks, meanWeeklyThroughput, weeklyScopeGrowth: growth };

  if (input.remaining <= 0) {
    return {
      trials, p50Weeks: 0, p85Weeks: 0, p95Weeks: 0, p50Days: 0, p85Days: 0, p95Days: 0,
      histogram: { 0: trials }, dayHistogram: { 0: trials }, dnfRate: 0, ...inputs,
    };
  }
  const dayHistogram: Record<number, number> = {};
  const dayOutcomes: number[] = [];

  const canProgress = capacity > 0 && samples.some((s) => s > 0);

  for (let i = 0; i < trials; i++) {
    let remaining = input.remaining;
    let week = 0;
    let lastWeekShare = 1;
    if (canProgress && samples.length > 0) {
      while (remaining > 0 && week < maxWeeks) {
        week++;
        const sampled = samples[Math.floor(rng() * samples.length)]!;
        const closed = stochasticRound(sampled * capacity, rng);
        // The finishing week rarely needs all seven days: the share of that week's
        // throughput the last items needed says which day the race ends on.
        lastWeekShare = closed > 0 ? Math.min(1, remaining / closed) : 1;
        remaining -= closed;
        if (remaining > 0) remaining += stochasticRound(growth, rng);
      }
    }
    if (remaining > 0) {
      dnf++;
      outcomes.push(maxWeeks + 1);
      dayOutcomes.push(maxWeeks * 7 + 1);
    } else {
      outcomes.push(week);
      histogram[week] = (histogram[week] ?? 0) + 1;
      const day = week === 0 ? 0 : (week - 1) * 7 + Math.max(1, Math.ceil(lastWeekShare * 7));
      dayOutcomes.push(day);
      dayHistogram[day] = (dayHistogram[day] ?? 0) + 1;
    }
  }

  outcomes.sort((a, b) => a - b);
  dayOutcomes.sort((a, b) => a - b);
  return {
    trials,
    p50Weeks: percentile(outcomes, 0.5),
    p85Weeks: percentile(outcomes, 0.85),
    p95Weeks: percentile(outcomes, 0.95),
    p50Days: percentile(dayOutcomes, 0.5),
    p85Days: percentile(dayOutcomes, 0.85),
    p95Days: percentile(dayOutcomes, 0.95),
    histogram,
    dayHistogram,
    dnfRate: dnf / trials,
    ...inputs,
  };
}

const DAY_MS = 86_400_000;

export function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** More than this share of races never finishing means there is no finish in sight. */
export const NO_FINISH_DNF_SHARE = 0.5;

/** Converts a weeks-based forecast into calendar dates and an on-time probability. */
export function toDatedForecast(
  result: ForecastResult,
  startDate: string,
  targetDate?: string,
): DatedForecast {
  // A percentile past the horizon is a race that never finished: no date, ever.
  const dateAt = (days: number) => (days > result.horizonWeeks * 7 ? null : addDays(startDate, days));
  const dated: DatedForecast = {
    ...result,
    startDate: startDate.slice(0, 10),
    p50Date: dateAt(result.p50Days),
    p85Date: dateAt(result.p85Days),
    p95Date: dateAt(result.p95Days),
    finishInSight: result.dnfRate <= NO_FINISH_DNF_SHARE,
  };
  if (targetDate) {
    // Whole calendar days, both as dates: the percentile dates above drop the start's
    // time of day, so the on-time cut must too, or a target week would count as late
    // after midday and on time before it.
    const daysToTarget = (Date.parse(targetDate.slice(0, 10)) - Date.parse(startDate.slice(0, 10))) / DAY_MS;
    let onTime = 0;
    for (const [days, count] of Object.entries(result.dayHistogram)) {
      if (Number(days) <= daysToTarget) onTime += count;
    }
    dated.targetDate = targetDate.slice(0, 10);
    dated.onTimeProbability = result.trials > 0 ? onTime / result.trials : 0;
  }
  return dated;
}

/** Buckets resolved dates into weekly throughput counts, oldest first. */
export function weeklyThroughputFrom(resolvedDates: string[], weeks: number, now: Date = new Date()): number[] {
  const counts = new Array<number>(weeks).fill(0);
  const end = now.getTime();
  for (const iso of resolvedDates) {
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t) || t > end) continue;
    const weeksAgo = Math.floor((end - t) / (7 * DAY_MS));
    if (weeksAgo < weeks) counts[weeks - 1 - weeksAgo]! += 1;
  }
  return counts;
}

/**
 * How many weeks of throughput to learn from: the race setup window, cut back
 * to how long the project has had work in it. Weeks before the first item was
 * created aren't weeks of zero output, they're weeks with no data; counting
 * them as zeros makes a young project's forecast hopelessly pessimistic.
 */
export function throughputWindowWeeks(createdDates: string[], maxWeeks: number, now: Date = new Date()): number {
  let first = Number.POSITIVE_INFINITY;
  for (const iso of createdDates) {
    const t = Date.parse(iso);
    if (Number.isFinite(t) && t < first) first = t;
  }
  if (!Number.isFinite(first)) return maxWeeks;
  const weeks = Math.ceil((now.getTime() - first) / (7 * DAY_MS));
  return Math.min(maxWeeks, Math.max(1, weeks));
}

/**
 * Share of mid-race scope that the forecast expects to land in this race. Not
 * everything filed during a race is for it: some is triaged out to a later
 * release, and some is a split of an item that is already counted. Halving is a
 * deliberately simple, conservative heuristic until forecasts are calibrated
 * against real outcomes from the daily snapshots.
 */
export const SCOPE_GROWTH_DAMPING = 0.5;

/**
 * Expected new items per week. Only items created after the race started count:
 * the backlog the race started with is the starting grid, not growth. The rate is
 * taken over the weeks since the start (capped at the throughput window, and never
 * less than one week so a few days can't spike it), then damped.
 */
export function weeklyScopeGrowth(
  createdDates: string[],
  raceStart: string,
  windowWeeks: number,
  now: Date = new Date(),
): number {
  const start = raceStartCutoff(raceStart);
  if (!Number.isFinite(start)) return 0;
  const windowStart = now.getTime() - Math.max(1, windowWeeks) * 7 * DAY_MS;
  const from = Math.max(start, windowStart);
  const end = now.getTime();
  let added = 0;
  for (const iso of createdDates) {
    const t = Date.parse(iso);
    if (Number.isFinite(t) && t > from && t <= end) added++;
  }
  const weeks = Math.max(1, (end - from) / (7 * DAY_MS));
  return (added / weeks) * SCOPE_GROWTH_DAMPING;
}

/**
 * The moment after which new work counts as added mid-race. A race start given
 * as a plain date covers that whole day: a backlog filed on the first day (often
 * hours after midnight) is the starting grid, not churn. A full timestamp is used
 * as-is. NaN for anything unparseable.
 */
export function raceStartCutoff(raceStart: string): number {
  const t = Date.parse(raceStart);
  if (!Number.isFinite(t)) return Number.NaN;
  return /^\d{4}-\d{2}-\d{2}$/.test(raceStart) ? t + DAY_MS : t;
}

/** The words every surface uses instead of a date when most races never finish. */
export const NO_FINISH_VERDICT = 'No finish in sight at this pace';

const approx = (n: number) => `≈${n >= 3 ? Math.round(n) : Math.round(n * 10) / 10}`;
const horizonWords = (weeks: number) => (weeks % 52 === 0 ? `${weeks / 52}-year` : `${weeks}-week`);

/**
 * Why the races don't finish, in one line, from the same inputs the simulation used:
 * either scope arrives faster than work is done, or the pace is too slow for the
 * remaining work inside the forecast horizon.
 */
export function noFinishReason(f: Pick<ForecastResult, 'meanWeeklyThroughput' | 'weeklyScopeGrowth' | 'horizonWeeks'>): string {
  const done = f.meanWeeklyThroughput;
  const added = f.weeklyScopeGrowth;
  if (done <= 0) return 'Nothing has finished in the throughput window, so there is no pace to forecast from.';
  if (added >= done) return `${approx(added)} items added a week vs ${approx(done)} finished.`;
  return `${approx(done)} finished a week vs ${approx(added)} added: the remaining work outlasts the ${horizonWords(f.horizonWeeks)} forecast horizon.`;
}

/** A percentile date for prose: the date, or a plain statement that it lies past the horizon. */
export function finishDateWords(date: string | null, f: Pick<ForecastResult, 'horizonWeeks'>): string {
  return date ? longDate(date) : `beyond the ${horizonWords(f.horizonWeeks)} forecast horizon`;
}

/** A week with fewer days of data than this says nothing reliable about pace: it is dropped. */
export const MIN_DAYS_IN_PARTIAL_WEEK = 2;

/**
 * The weekly throughput samples the forecast learns from, oldest first. The window
 * is cut to the project's age (throughputWindowWeeks), so its oldest week usually
 * starts before the first issue existed. That week is scaled up to a full week by
 * the days of data it actually has, or dropped when it has under two days: two
 * items closed on a project's first evening are not a two-item week.
 */
export function weeklyThroughputSamples(
  resolvedDates: string[],
  createdDates: string[],
  maxWeeks: number,
  now: Date = new Date(),
): number[] {
  const weeks = throughputWindowWeeks(createdDates, maxWeeks, now);
  const counts = weeklyThroughputFrom(resolvedDates, weeks, now);
  let first = Number.POSITIVE_INFINITY;
  for (const iso of createdDates) {
    const t = Date.parse(iso);
    if (Number.isFinite(t) && t < first) first = t;
  }
  if (!Number.isFinite(first) || counts.length === 0) return counts;
  const oldestStart = now.getTime() - weeks * 7 * DAY_MS;
  const oldestEnd = oldestStart + 7 * DAY_MS;
  const dataDays = (oldestEnd - Math.max(first, oldestStart)) / DAY_MS;
  if (dataDays >= 7) return counts;
  if (dataDays < MIN_DAYS_IN_PARTIAL_WEEK) return counts.slice(1);
  return [counts[0]! * (7 / dataDays), ...counts.slice(1)];
}
