import { monteCarloForecast, toDatedForecast } from './forecast';
import type { StrategyResult, StrategyScenario, WorkItem } from './types';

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
  const seed = ctx.seed ?? 7;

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
