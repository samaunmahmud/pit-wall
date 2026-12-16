import { deliveryStatus, type DeliveryStatus } from './stakeholderUpdate';
import { FORECAST_CALL_ID } from './radio';
import { NO_FINISH_VERDICT, addDays, noFinishReason } from './forecast';
import type { DatedForecast, RadioCall, RadioPriority } from './types';

/**
 * The headline of the pit wall: will we make it, what's the biggest problem,
 * and what do we do. Pure presentation over existing forecast and radio data,
 * so it computes no new numbers, only picks and phrases them.
 */

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayNumber = (iso: string) => Math.floor(Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / DAY_MS);

/** Whole calendar days from a to b (both YYYY-MM-DD or ISO), positive when b is later. */
export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

/** "19 Dec", or "16 Jan 2027" when the year differs from the reference date's. */
export function shortDate(iso: string, reference?: string): string {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  const base = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  const refYear = reference ? new Date(reference).getUTCFullYear() : d.getUTCFullYear();
  return d.getUTCFullYear() === refYear ? base : `${base} ${d.getUTCFullYear()}`;
}

const RANK: Record<RadioPriority, number> = { box: 0, warning: 1, info: 2 };

/**
 * The one call to show next to the headline: the highest priority, and within it
 * a call about a specific epic, because that names a problem someone can act on.
 * The general forecast call would only repeat the headline. Ties keep feed order.
 */
export function mostUrgentCall(calls: readonly RadioCall[]): RadioCall | null {
  let best: RadioCall | null = null;
  for (const c of calls) {
    if (!best) {
      best = c;
      continue;
    }
    const byPriority = RANK[c.priority] - RANK[best.priority];
    if (byPriority < 0 || (byPriority === 0 && c.epicKey && !best.epicKey)) best = c;
  }
  return best;
}

/**
 * The team radio under the hero: every call except the two the hero already says,
 * the engineer's call itself and the whole-race forecast call (the headline).
 */
export function radioFeed(calls: readonly RadioCall[]): RadioCall[] {
  const shown = mostUrgentCall(calls);
  return calls.filter((c) => c !== shown && c.id !== FORECAST_CALL_ID);
}

export interface RaceHeadline {
  status: DeliveryStatus;
  /** Rounded on-time %, or null without a reliable forecast and a target. */
  pct: number | null;
  /** One line: the odds and what they mean. */
  verdict: string;
  /** Days from target to the P85 finish: positive is late, negative is spare. Null without a target. */
  slipDays: number | null;
  /** Second line: the P85 finish against the target, in words. */
  detail: string;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** "28 days" reads as noise at a glance; past two weeks, round to weeks. */
export function gapWords(days: number): string {
  const d = Math.abs(days);
  return d >= 14 ? plural(Math.round(d / 7), 'week') : plural(d, 'day');
}

function draggingSentence(boxCount: number): string {
  if (boxCount <= 0) return '';
  const n = NUMBER_WORDS[boxCount] ?? String(boxCount);
  return boxCount === 1 ? ' One epic is dragging the date.' : ` ${n} epics are dragging the date.`;
}

/**
 * Uses the same 80% / 50% bands as the radio and the stakeholder update.
 * `boxCount` is how many epics are on red (box) telemetry; it only adds words.
 */
export function raceHeadline(forecast: DatedForecast, reliable: boolean, now: string, boxCount = 0): RaceHeadline {
  const target = forecast.targetDate;
  if (!reliable) {
    return {
      status: 'no_forecast',
      pct: null,
      verdict: 'No lap times yet.',
      slipDays: null,
      detail: 'The forecast appears once work starts closing.',
    };
  }
  const pctNow = forecast.onTimeProbability === undefined || !target ? null : Math.round(forecast.onTimeProbability * 100);
  if (!forecast.finishInSight || forecast.p50Date === null) {
    return {
      status: pctNow === null ? 'no_forecast' : (deliveryStatus(forecast.onTimeProbability!, true) as Exclude<DeliveryStatus, 'no_forecast'>),
      pct: pctNow,
      verdict: NO_FINISH_VERDICT,
      slipDays: null,
      detail: `${noFinishReason(forecast)} Make a strategy call: cut an epic or add capacity.`,
    };
  }
  if (forecast.p85Date === null) {
    // Most races finish, but more than 15% never do: the P85 has no date to show.
    const neverPct = Math.round(forecast.dnfRate * 100);
    return {
      status: pctNow === null ? 'no_forecast' : (deliveryStatus(forecast.onTimeProbability!, true) as Exclude<DeliveryStatus, 'no_forecast'>),
      pct: pctNow,
      verdict: `Half the races finish by ${shortDate(forecast.p50Date, now)}`,
      slipDays: null,
      detail: `${neverPct}% of simulated races never finish. ${noFinishReason(forecast)}`,
    };
  }
  const p85 = shortDate(forecast.p85Date, now);
  const races = `85% of ${forecast.trials.toLocaleString('en-GB')} simulated races finish by ${p85}.`;
  if (!target || forecast.onTimeProbability === undefined) {
    return {
      status: 'no_forecast',
      pct: null,
      verdict: `Likely finish ${p85}`,
      slipDays: null,
      detail: `${races} Set a target date in race setup to see the odds of making it.`,
    };
  }
  const status = deliveryStatus(forecast.onTimeProbability, true) as Exclude<DeliveryStatus, 'no_forecast'>;
  const pct = Math.round(forecast.onTimeProbability * 100);
  const slipDays = daysBetween(target, forecast.p85Date);
  const verdict =
    slipDays > 0 ? `Likely finish ${p85} — ${gapWords(slipDays)} after target`
    : slipDays < 0 ? `Likely finish ${p85} — ${gapWords(slipDays)} to spare`
    : `Likely finish ${p85}, right on target`;
  return {
    status,
    pct,
    verdict,
    slipDays,
    detail: races + (slipDays > 0 ? draggingSentence(boxCount) : ''),
  };
}

export interface FinishBar {
  /** Weeks from today; the bar is "finished by the end of this week". */
  week: number;
  /** 0..1 of the tallest bar. */
  height: number;
  /** After the target week (the same cut the on-time % uses). */
  late: boolean;
  /** Less than 0.5% of races: drawn as a dash so the tail stays visible but quiet. */
  tail: boolean;
}

export interface FinishWindow {
  bars: FinishBar[];
  /** Columns on the axis (weeks 0..span-1). */
  span: number;
  /** Mark positions in weeks from today (fractional for the target). */
  marks: { target?: number; p50: number; p85: number; p95: number };
}

/**
 * The hero's finish-window chart: the forecast histogram as one bar per week from
 * today, coloured by whether that week makes the target, plus where the target and
 * P50/P85/P95 sit on the same week axis. Pure geometry over the existing forecast.
 */
const TAIL_WEEKS = 4;

export function finishWindow(forecast: DatedForecast, now: string): FinishWindow {
  const counts = Object.entries(forecast.histogram).map(([w, c]) => [Number(w), c] as const);
  const max = Math.max(1, ...counts.map(([, c]) => c));
  const total = Math.max(1, forecast.trials);
  const targetDays = forecast.targetDate ? daysBetween(now, forecast.targetDate) : null;
  const targetWeek = targetDays === null ? null : Math.floor(targetDays / 7);
  const histLast = Math.max(0, ...counts.filter(([, c]) => c > 0).map(([w]) => w));
  // A P95 past the last bar means unfinished (DNF) races; don't stretch the axis to the cap.
  const p95 = Math.min(forecast.p95Weeks, histLast + 1);
  // The last 5% of races can trail on for months; past a few weeks after P95 (or the
  // target) they'd only squash the bars that matter, so the axis stops there.
  const lastWeek = Math.min(Math.max(histLast, p95), Math.ceil(Math.max(p95, targetDays === null ? 0 : targetDays / 7)) + TAIL_WEEKS);
  const bars: FinishBar[] = [];
  for (let week = 0; week <= lastWeek; week++) {
    const c = forecast.histogram[week] ?? 0;
    if (c === 0) continue;
    bars.push({ week, height: c / max, late: targetWeek !== null && week > targetWeek, tail: c / total < 0.005 });
  }
  const marks: FinishWindow['marks'] = {
    p50: Math.min(forecast.p50Weeks, lastWeek),
    p85: Math.min(forecast.p85Weeks, lastWeek),
    p95: Math.min(forecast.p95Weeks, lastWeek),
  };
  if (targetDays !== null) marks.target = Math.max(0, targetDays / 7);
  const span = Math.max(lastWeek, Math.ceil(marks.target ?? 0)) + 2;
  return { bars, span, marks };
}

export interface FinishOdds {
  /** Weeks from the forecast start. */
  week: number;
  /** The date the week ends: finishing "by" this date, as P50/P85/P95 dates are counted. */
  date: string;
  /** 0..1 share of simulated races finished by the end of this week. */
  chance: number;
}

/**
 * The scrubber under the hero chart: for any week on the axis, the chance of
 * finishing by then. Cumulative over the same histogram and the same week-to-date
 * rule as the on-time % and the percentile dates, so the numbers always agree.
 * Unfinished (DNF) races never count as finished.
 */
export function finishOdds(forecast: DatedForecast, week: number): FinishOdds {
  const w = Math.max(0, Math.floor(week));
  let finished = 0;
  for (const [k, c] of Object.entries(forecast.dayHistogram ?? {})) if (Number(k) <= w * 7) finished += c;
  return {
    week: w,
    date: addDays(forecast.startDate, w * 7),
    chance: forecast.trials > 0 ? Math.min(1, finished / forecast.trials) : 0,
  };
}

/** "62%", but "<1%" and ">99%" at the ends so a near-certainty never reads as a certainty. */
export function oddsWords(chance: number): string {
  if (chance <= 0) return '0%';
  if (chance >= 1) return '100%';
  const pct = Math.round(chance * 100);
  if (pct < 1) return '<1%';
  if (pct > 99) return '>99%';
  return `${pct}%`;
}
