import { createRng, percentile, stochasticRound } from './forecast';

/**
 * Qualifying: is a short-term commitment (a sprint, or the next two weeks)
 * realistic given how much the team has actually been finishing? Pure Monte
 * Carlo over the same weekly throughput history as the race forecast. Where the
 * commitment comes from (board sprint or a number in race setup) is the
 * caller's business.
 */

export interface QualifyingInput {
  /** Items committed to for the window. */
  committed: number;
  /** Items completed per week, oldest first (same series the forecast uses). */
  weeklyThroughput: number[];
  /** Calendar days in the window, e.g. 14 for a two-week sprint. */
  days: number;
  /** Multiplier on throughput, e.g. 0.8 if a fifth of the team is away. */
  capacityFactor?: number;
  trials?: number;
  seed?: number;
}

export type QualifyingVerdict = 'safe' | 'tight' | 'overcommitted' | 'no_history';

export interface QualifyingResult {
  committed: number;
  days: number;
  /** 0..1 chance of finishing everything committed inside the window. */
  probability: number;
  /** Median items finished in the window. */
  likelyItems: number;
  /** 85% of simulations finish at least this many: the number to commit to. */
  confidentItems: number;
  /** How many items over the confident number the commitment is (0 if within). */
  overBy: number;
  verdict: QualifyingVerdict;
}

/** Same confidence bar as the forecast's P85. */
export const SAFE_PROBABILITY = 0.85;
export const TIGHT_PROBABILITY = 0.5;

export function qualify(input: QualifyingInput): QualifyingResult {
  const committed = Math.max(0, Math.round(input.committed));
  const days = Math.max(0, Math.round(input.days));
  const trials = input.trials ?? 10_000;
  const capacity = Math.max(0, input.capacityFactor ?? 1);
  const samples = input.weeklyThroughput.filter((n) => Number.isFinite(n) && n >= 0);
  const base = { committed, days };

  if (!samples.some((s) => s > 0) || capacity === 0) {
    return { ...base, probability: 0, likelyItems: 0, confidentItems: 0, overBy: committed, verdict: 'no_history' };
  }

  const rng = createRng(input.seed ?? 42);
  const fullWeeks = Math.floor(days / 7);
  const partial = (days % 7) / 7;
  const sample = () => samples[Math.floor(rng() * samples.length)]! * capacity;

  const delivered: number[] = [];
  let made = 0;
  for (let i = 0; i < trials; i++) {
    let done = 0;
    for (let w = 0; w < fullWeeks; w++) done += stochasticRound(sample(), rng);
    if (partial > 0) done += stochasticRound(sample() * partial, rng);
    delivered.push(done);
    if (done >= committed) made++;
  }
  delivered.sort((a, b) => a - b);

  const probability = made / trials;
  const confidentItems = percentile(delivered, 1 - SAFE_PROBABILITY);
  return {
    ...base,
    probability,
    likelyItems: percentile(delivered, 0.5),
    confidentItems,
    overBy: Math.max(0, committed - confidentItems),
    verdict: probability >= SAFE_PROBABILITY ? 'safe' : probability >= TIGHT_PROBABILITY ? 'tight' : 'overcommitted',
  };
}

/** One-line call for the radio and the agent. Numbers only from the result. */
export function describeQualifying(r: QualifyingResult): string {
  const window = `${r.days} day${r.days === 1 ? '' : 's'}`;
  const pct = Math.round(r.probability * 100);
  switch (r.verdict) {
    case 'no_history':
      return `No completed work yet, so ${r.committed} items in ${window} can't be checked.`;
    case 'safe':
      return `Qualifying safe. ${pct}% chance of finishing ${r.committed} items in ${window}.`;
    case 'tight':
      return `Qualifying tight. ${pct}% chance on ${r.committed} items in ${window}; ${r.confidentItems} is the safe number.`;
    case 'overcommitted':
      return `Over-committed by ${r.overBy}. Only ${pct}% chance of ${r.committed} items in ${window}; commit to ${r.confidentItems}.`;
  }
}
