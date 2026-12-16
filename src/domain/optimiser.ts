import { simulateStrategy, type StrategyContext } from './strategy';
import type { StrategyResult, StrategyScenario } from './types';

/**
 * "Find a way to make the date": search the strategy calls a lead actually has
 * (box an epic, add capacity, or both) for the cheapest one that makes the
 * target date likely. Every candidate runs through the same seeded engine as
 * the what-if panel, so the answer can be replayed there number for number.
 *
 * Cost is in work items, so levers compare fairly: boxing an epic costs its open
 * items (scope the customer won't get in this release); adding N% capacity costs
 * three times N% of the open work, because capacity is slow to find and new people slow
 * a team down before they speed it up. Cheapest wins; ties go to the higher
 * on-time chance. Only material epics are boxed (see MIN_CUT_SHARE): boxing a
 * one-item epic to nudge a number is not a strategy anyone would call. And when
 * the caller says which epics are struggling (amber or red), only those are
 * boxed: you box the car in trouble, not the one running cleanly, because
 * cutting on-pace work throws away what is going well.
 */

/** "Likely" in the rest of the app: the forecast's P85 line. */
export const SAFE_ON_TIME = 0.85;

/** Capacity steps a lead can plausibly find (overtime, a borrowed engineer). */
export const CAPACITY_STEPS = [10, 20] as const;

/** Capacity costs this many times its share of the open work (see above). */
export const CAPACITY_COST_WEIGHT = 3;

/** An epic is worth boxing only if it holds at least this share of the open work. */
export const MIN_CUT_SHARE = 0.1;

export interface StrategyOption {
  scenario: StrategyScenario;
  /** Cost in work items (see above). */
  cost: number;
  onTime: number;
}

export interface OptimiserResult {
  /** found = a strategy reaches the safe bar; on_course = no change needed; out_of_reach = best effort shown. */
  verdict: 'found' | 'on_course' | 'out_of_reach' | 'no_target';
  baselineOnTime: number | null;
  best: StrategyOption | null;
  /** The full forecast comparison for `best`, ready for the strategy panel. */
  result: StrategyResult | null;
  /** How many strategies were simulated. */
  tried: number;
  /** The target the search aimed for. */
  safeBar: number;
}

function candidates(openByEpic: Map<string, number>, openTotal: number, eligible?: ReadonlySet<string>): StrategyOption[] {
  const epics = [...openByEpic.entries()].filter(
    ([key, n]) => n > 0 && n >= MIN_CUT_SHARE * openTotal && (!eligible || eligible.has(key)),
  );
  const capCost = (pct: number) => Math.round((pct / 100) * openTotal * CAPACITY_COST_WEIGHT * 10) / 10;
  const out: Omit<StrategyOption, 'onTime'>[] = [];
  for (const [key, n] of epics) out.push({ scenario: { cutEpics: [key] }, cost: n });
  for (const pct of CAPACITY_STEPS) out.push({ scenario: { capacityChangePct: pct }, cost: capCost(pct) });
  for (const [key, n] of epics) {
    for (const pct of CAPACITY_STEPS) out.push({ scenario: { cutEpics: [key], capacityChangePct: pct }, cost: n + capCost(pct) });
  }
  for (let i = 0; i < epics.length; i++) {
    for (let j = i + 1; j < epics.length; j++) {
      out.push({ scenario: { cutEpics: [epics[i]![0], epics[j]![0]] }, cost: epics[i]![1] + epics[j]![1] });
    }
  }
  return out.map((c) => ({ ...c, onTime: 0 }));
}

/**
 * @param boxable epics that may be boxed (the struggling ones); every epic when omitted.
 */
export function findStrategy(ctx: StrategyContext, boxable?: ReadonlySet<string>, safeBar = SAFE_ON_TIME): OptimiserResult {
  if (!ctx.targetDate) return { verdict: 'no_target', baselineOnTime: null, best: null, result: null, tried: 0, safeBar };
  const open = ctx.items.filter((i) => i.statusCategory !== 'done');
  const openByEpic = new Map<string, number>();
  for (const i of open) if (i.epicKey) openByEpic.set(i.epicKey, (openByEpic.get(i.epicKey) ?? 0) + 1);

  const none = simulateStrategy(ctx, {});
  const baselineOnTime = none.baseline.onTimeProbability ?? 0;
  if (baselineOnTime >= safeBar) {
    return { verdict: 'on_course', baselineOnTime, best: { scenario: {}, cost: 0, onTime: baselineOnTime }, result: none, tried: 1, safeBar };
  }

  const options = candidates(openByEpic, open.length, boxable);
  const results = new Map<StrategyOption, StrategyResult>();
  for (const o of options) {
    const r = simulateStrategy(ctx, o.scenario);
    o.onTime = r.scenario.onTimeProbability ?? 0;
    results.set(o, r);
  }
  const byCost = (a: StrategyOption, b: StrategyOption) => a.cost - b.cost || b.onTime - a.onTime;
  const winning = options.filter((o) => o.onTime >= safeBar).sort(byCost)[0];
  if (winning) {
    return { verdict: 'found', baselineOnTime, best: winning, result: results.get(winning)!, tried: options.length + 1, safeBar };
  }
  // Nothing reaches the bar: show the strongest option, cheapest among equals.
  const strongest = [...options].sort((a, b) => b.onTime - a.onTime || a.cost - b.cost)[0] ?? null;
  return {
    verdict: 'out_of_reach',
    baselineOnTime,
    best: strongest && strongest.onTime > baselineOnTime ? strongest : null,
    result: strongest && strongest.onTime > baselineOnTime ? results.get(strongest)! : null,
    tried: options.length + 1,
    safeBar,
  };
}

/** One plain sentence for the radio, the panel and the agent. */
export function describeStrategy(r: OptimiserResult, epicName: (key: string) => string = (k) => k): string {
  const pct = (x: number | null) => `${Math.round((x ?? 0) * 100)}%`;
  if (r.verdict === 'no_target') return 'Set a target date in race setup to search for a strategy.';
  if (r.verdict === 'on_course') return `No change needed: ${pct(r.baselineOnTime)} chance of making the date as it stands.`;
  if (!r.best) return `No strategy in reach moves the date: still ${pct(r.baselineOnTime)} on time. Talk about the date itself.`;
  const levers: string[] = [];
  const cut = r.best.scenario.cutEpics ?? [];
  if (cut.length) levers.push(`box ${cut.map((k) => `${epicName(k)} (${k})`).join(' and ')}`);
  if (r.best.scenario.capacityChangePct) levers.push(`add ${r.best.scenario.capacityChangePct}% capacity`);
  const plan = levers.join(' and ');
  const head = plan.charAt(0).toUpperCase() + plan.slice(1);
  return r.verdict === 'found'
    ? `${head}: on-time chance goes from ${pct(r.baselineOnTime)} to ${pct(r.best.onTime)}.`
    : `Best available: ${plan}, from ${pct(r.baselineOnTime)} to ${pct(r.best.onTime)}. Still short of ${pct(r.safeBar)}: the date itself needs a conversation.`;
}

/** The epics worth boxing: anything not on track. */
export const struggling = (cars: { epicKey: string; state: string }[]): Set<string> =>
  new Set(cars.filter((c) => c.state !== 'green').map((c) => c.epicKey));
