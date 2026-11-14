import { deliveryStatus, type DeliveryStatus } from './stakeholderUpdate';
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

const VERDICT_TAIL: Record<Exclude<DeliveryStatus, 'no_forecast'>, string> = {
  on_track: 'Keep it clean.',
  at_risk: 'Manage the gap.',
  off_track: 'Box box.',
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Uses the same 80% / 50% bands as the radio and the stakeholder update. */
export function raceHeadline(forecast: DatedForecast, reliable: boolean, now: string): RaceHeadline {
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
  if (!target || forecast.onTimeProbability === undefined) {
    return {
      status: 'no_forecast',
      pct: null,
      verdict: `Likely finish ${shortDate(forecast.p85Date, now)}.`,
      slipDays: null,
      detail: 'Set a target date in race setup to see the odds of making it.',
    };
  }
  const status = deliveryStatus(forecast.onTimeProbability, true) as Exclude<DeliveryStatus, 'no_forecast'>;
  const pct = Math.round(forecast.onTimeProbability * 100);
  const slipDays = daysBetween(target, forecast.p85Date);
  const p85 = `P85 finish ${shortDate(forecast.p85Date, now)}`;
  const detail =
    slipDays > 0 ? `${p85}, ${plural(slipDays, 'day')} after target.`
    : slipDays < 0 ? `${p85}, ${plural(-slipDays, 'day')} to spare.`
    : `${p85}, right on target.`;
  return {
    status,
    pct,
    verdict: `${pct}% chance of making ${shortDate(target, now)}. ${VERDICT_TAIL[status]}`,
    slipDays,
    detail,
  };
}

export interface TimelineMark {
  key: 'today' | 'p50' | 'p85' | 'p95' | 'target';
  date: string;
  /** 0..1 across the timeline. */
  at: number;
}

/**
 * Positions for the forecast timeline: today on the left, then the P50–P95 range
 * and the target, with a little room after the last date so its label fits.
 */
export function forecastTimeline(forecast: DatedForecast, now: string): TimelineMark[] {
  const today = now.slice(0, 10);
  const dates: Array<[TimelineMark['key'], string]> = [
    ['today', today],
    ['p50', forecast.p50Date],
    ['p85', forecast.p85Date],
    ['p95', forecast.p95Date],
  ];
  if (forecast.targetDate) dates.push(['target', forecast.targetDate]);
  const start = Math.min(...dates.map(([, d]) => dayNumber(d)));
  const end = Math.max(...dates.map(([, d]) => dayNumber(d)));
  const span = Math.max(1, end - start) * 1.08;
  return dates.map(([key, date]) => ({ key, date, at: (dayNumber(date) - start) / span }));
}
