import { NO_FINISH_VERDICT, finishDateWords, noFinishReason } from './forecast';
import type { QualifyingView } from './qualifying';
import { riskScore } from './telemetry';
import type { CarTrend, RaceTrends } from './trends';

/** "1 item", "2 items", "1.5 days". */
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
import type { CarTelemetry, DatedForecast, RadioCall } from './types';

/** The one call about the whole race's forecast (the others are about one epic or the sprint). */
export const FORECAST_CALL_ID = 'radio-forecast';

/**
 * Deterministic, rule-based radio calls. These are the guaranteed baseline;
 * the LLM layer can rephrase or expand them, but never invent the numbers.
 */
export function generateRadioCalls(
  cars: CarTelemetry[],
  forecast: DatedForecast,
  now = new Date(),
  { forecastReliable = true }: { forecastReliable?: boolean } = {},
): RadioCall[] {
  const calls: RadioCall[] = [];
  const at = now.toISOString();
  let n = 0;
  const id = () => `radio-${now.getTime()}-${n++}`;

  // With no completed work to learn from, the forecast says 0% on-time for every
  // project. Shouting "box box" about that would be noise, so stay quiet on dates.
  if (forecastReliable && forecast.onTimeProbability !== undefined && forecast.targetDate) {
    const pct = Math.round(forecast.onTimeProbability * 100);
    const p85 = finishDateWords(forecast.p85Date, forecast);
    if (!forecast.finishInSight) {
      calls.push({
        id: FORECAST_CALL_ID,
        priority: 'box',
        createdAt: at,
        message: `Box box. ${NO_FINISH_VERDICT}: ${noFinishReason(forecast)} We need a strategy call.`,
      });
    } else if (pct < 50) {
      calls.push({
        id: FORECAST_CALL_ID,
        priority: 'box',
        createdAt: at,
        message: `Box box. ${pct}% chance of making ${forecast.targetDate}. P85 finish is ${p85}. We need a strategy call.`,
      });
    } else if (pct < 80) {
      calls.push({
        id: FORECAST_CALL_ID,
        priority: 'warning',
        createdAt: at,
        message: `Target is marginal. ${pct}% on-time, P85 ${p85}. Manage the gap.`,
      });
    } else {
      calls.push({
        id: FORECAST_CALL_ID,
        priority: 'info',
        createdAt: at,
        message: `Good pace. ${pct}% on-time for ${forecast.targetDate}. Keep it clean.`,
      });
    }
  }

  const ranked = [...cars].sort((a, b) => riskScore(b) - riskScore(a));
  for (const car of ranked.slice(0, 3)) {
    if (car.state === 'green') continue;
    const parts: string[] = [];
    if (car.blockers > 0) parts.push(`${count(car.blockers, 'blocker')}, oldest ${count(car.oldestBlockerDays, 'day')}`);
    if (car.addedSinceStart > 0) parts.push(`${count(car.addedSinceStart, 'item')} added since lights out`);
    if (car.pace < 0.85) parts.push(`pace ${Math.round(car.pace * 100)}% of required`);
    if (car.engineTemp >= 55) parts.push(`engine running hot, WIP is stacking up`);
    calls.push({
      id: id(),
      priority: car.state === 'red' ? 'box' : 'warning',
      epicKey: car.epicKey,
      createdAt: at,
      message: `${car.name}: ${parts.join('; ') || 'degrading'}. ${
        car.state === 'red' ? 'Recommend we box this one — review scope.' : 'Watch this.'
      }`,
    });
  }
  return calls;
}

/** At most this many tyre-trend calls, so history never drowns out the live calls. */
export const MAX_TYRE_TREND_CALLS = 2;

/**
 * "Tyre wear rising" calls from the daily snapshot trends. Separate from
 * generateRadioCalls because history loads after the race. Only rising wear
 * over at least one real day is called, worst rise first.
 */
export function tyreTrendRadioCalls(cars: CarTelemetry[], trends: RaceTrends, now = new Date()): RadioCall[] {
  const at = now.toISOString();
  return cars
    .map((car) => ({ car, trend: trends[car.epicKey] }))
    .filter(
      (x): x is { car: CarTelemetry; trend: CarTrend } =>
        x.trend?.tyreDirection === 'rising' && x.trend.tyreSpanDays >= 1,
    )
    .sort((a, b) => b.trend.tyreDelta - a.trend.tyreDelta || a.car.epicKey.localeCompare(b.car.epicKey))
    .slice(0, MAX_TYRE_TREND_CALLS)
    .map(({ car, trend }) => {
      const days = trend.tyreSpanDays;
      return {
        id: `radio-tyre-trend-${car.epicKey}`,
        priority: 'warning' as const,
        epicKey: car.epicKey,
        createdAt: at,
        message: `${car.name}: tyre wear up ${trend.tyreDelta} in ${days} day${days === 1 ? '' : 's'}, now ${Math.round(
          car.tyreWear,
        )}. Degradation building: check blockers, reopens and added scope.`,
      };
    });
}

/**
 * Qualifying call: only when the short-term commitment is in doubt. A safe
 * commitment stays off the radio; the qualifying panel already says so.
 */
export function qualifyingRadioCall(q: QualifyingView | null, now = new Date()): RadioCall | null {
  if (!q || q.committed === 0) return null;
  if (q.verdict !== 'tight' && q.verdict !== 'overcommitted') return null;
  return {
    id: `radio-qualifying-${q.source}`,
    priority: q.verdict === 'overcommitted' ? 'box' : 'warning',
    createdAt: now.toISOString(),
    message: q.summary,
  };
}
