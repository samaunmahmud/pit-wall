import { FORECAST_SEED, monteCarloForecast, toDatedForecast } from './forecast';
import type { CutGain, StrategyResult, StrategyScenario, WorkItem } from './types';

const DAY_MS = 86_400_000;

export interface StrategyContext {
  items: WorkItem[];
  weeklyThroughput: number[];
  weeklyScopeGrowth: number;
  startDate: string;
  targetDate?: string;
  seed?: number;
}

/** Runs baseline vs scenario forecasts with the same seed so the comparison is fair. */
export function simulateStrategy(ctx: StrategyContext, scenario: StrategyScenario): StrategyResult {
  const cut = new Set(scenario.cutEpics ?? []);
  const open = ctx.items.filter((i) => i.statusCategory !== 'done');
  const remainingBaseline = open.length;
  const remainingScenario = open.filter((i) => !i.epicKey || !cut.has(i.epicKey)).length;
  const capacityFactor = 1 + (scenario.capacityChangePct ?? 0) / 100;
  // Same default seed as the race forecast, so the baseline here matches the hero's numbers.
  const seed = ctx.seed ?? FORECAST_SEED;

  const base = monteCarloForecast({
    weeklyThroughput: ctx.weeklyThroughput,
    remaining: remainingBaseline,
    weeklyScopeGrowth: ctx.weeklyScopeGrowth,
    seed,
  });
  const scen = monteCarloForecast({
    weeklyThroughput: ctx.weeklyThroughput,
    remaining: remainingScenario,
    weeklyScopeGrowth: ctx.weeklyScopeGrowth,
    capacityFactor,
    seed,
  });

  const baseline = toDatedForecast(base, ctx.startDate, ctx.targetDate);
  const scenarioF = toDatedForecast(scen, ctx.startDate, ctx.targetDate);
  const daysSavedP85 = Math.round(
    (new Date(baseline.p85Date).getTime() - new Date(scenarioF.p85Date).getTime()) / DAY_MS,
  );

  const bits: string[] = [];
  if (cut.size) bits.push(`cut ${[...cut].join(', ')} (${remainingBaseline - remainingScenario} items)`);
  if (scenario.capacityChangePct) bits.push(`${scenario.capacityChangePct > 0 ? '+' : ''}${scenario.capacityChangePct}% capacity`);

  return {
    baseline,
    scenario: scenarioF,
    daysSavedP85,
    description: bits.length ? bits.join(' and ') : 'no change',
  };
}

/**
 * For every epic with open work: how many days the P85 finish moves earlier if that
 * epic alone is boxed (cut). One extra simulation per epic, all on the same seed as
 * the baseline, so the differences come from the cut and not from sampling noise.
 * The forecast steps in whole weeks, so gains are multiples of 7 days; 0 is honest
 * "not enough to move the date". Sorted by days gained, then open items, then key.
 */
export function epicCutGains(
  ctx: Omit<StrategyContext, 'targetDate'>,
  epicKeys: string[],
): CutGain[] {
  const open = ctx.items.filter((i) => i.statusCategory !== 'done');
  const seed = ctx.seed ?? FORECAST_SEED;
  const weeksFor = (remaining: number) =>
    monteCarloForecast({ weeklyThroughput: ctx.weeklyThroughput, remaining, weeklyScopeGrowth: ctx.weeklyScopeGrowth, seed }).p85Weeks;
  const baseWeeks = weeksFor(open.length);
  const gains: CutGain[] = [];
  for (const epicKey of new Set(epicKeys)) {
    const openItems = open.filter((i) => i.epicKey === epicKey).length;
    if (openItems === 0) continue;
    gains.push({ epicKey, openItems, daysGainedP85: Math.max(0, (baseWeeks - weeksFor(open.length - openItems)) * 7) });
  }
  return gains.sort((a, b) => b.daysGainedP85 - a.daysGainedP85 || b.openItems - a.openItems || a.epicKey.localeCompare(b.epicKey));
}
