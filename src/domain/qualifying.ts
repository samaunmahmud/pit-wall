import { createRng, percentile, stochasticRound } from './forecast';
import { plural } from './format';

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
      return `No completed work yet, so ${plural(r.committed, 'item')} in ${window} can't be checked.`;
    case 'safe':
      return `Qualifying safe. ${pct}% chance of finishing ${plural(r.committed, 'item')} in ${window}.`;
    // A safe number of 0 means throughput has too many empty weeks to promise
    // anything at 85%; "commit to 0" would read as a joke, so say that instead.
    case 'tight':
      return r.confidentItems > 0
        ? `Qualifying tight. ${pct}% chance on ${plural(r.committed, 'item')} in ${window}; ${r.confidentItems} is the safe number.`
        : `Qualifying tight. ${pct}% chance on ${plural(r.committed, 'item')} in ${window}; throughput is too uneven to name a safe number.`;
    case 'overcommitted':
      return r.confidentItems > 0
        ? `Over-committed by ${r.overBy}. Only ${pct}% chance of ${plural(r.committed, 'item')} in ${window}; commit to ${r.confidentItems}.`
        : `Over-committed. Only ${pct}% chance of ${plural(r.committed, 'item')} in ${window}; throughput is too uneven to name a safe number.`;
  }
}

// ---------------------------------------------------------------------------
// Where the commitment comes from: the board's active sprint when there is one,
// otherwise the number set in race setup. Both become the same Commitment shape.
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

/** The project's active sprint, already reduced to counts by the Jira adapter. */
export interface ActiveSprint {
  name: string;
  /** ISO date-time the sprint is due to end. */
  endDate: string;
  /** Work items in the sprint (epics excluded). */
  total: number;
  done: number;
}

/** Race setup's fallback commitment: `items` in the next `days`. Null items = not set. */
export interface SetupCommitment {
  items: number | null;
  days: number;
}

export type CommitmentSource = 'sprint' | 'setup';

export interface Commitment {
  source: CommitmentSource;
  /** Sprint name, or a description of the setup window. */
  label: string;
  /** Items still to finish inside the window. */
  remaining: number;
  /** Whole days left in the window (0 = ends today or already overdue). */
  days: number;
  /** YYYY-MM-DD the window closes. */
  endDate: string;
  /** Sprint scope and progress; absent for a setup commitment. */
  sprintTotal?: number;
  sprintDone?: number;
}

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Sprint first, setup second, null when there is neither. */
export function pickCommitment(sprint: ActiveSprint | null, setup: SetupCommitment, now: Date = new Date()): Commitment | null {
  if (sprint) {
    const end = Date.parse(sprint.endDate);
    if (Number.isFinite(end)) {
      const total = Math.max(0, Math.round(sprint.total));
      const done = Math.min(total, Math.max(0, Math.round(sprint.done)));
      return {
        source: 'sprint',
        label: sprint.name.trim() || 'Active sprint',
        remaining: total - done,
        days: Math.max(0, Math.ceil((end - now.getTime()) / DAY_MS)),
        endDate: isoDay(end),
        sprintTotal: total,
        sprintDone: done,
      };
    }
  }
  if (setup.items !== null && setup.items > 0 && setup.days > 0) {
    return {
      source: 'setup',
      label: `Next ${plural(setup.days, 'day')}`,
      remaining: Math.round(setup.items),
      days: setup.days,
      endDate: isoDay(now.getTime() + setup.days * DAY_MS),
    };
  }
  return null;
}

/** What the UI, radio and agent show: the commitment plus the simulation's answer. */
export interface QualifyingView extends QualifyingResult {
  source: CommitmentSource;
  label: string;
  endDate: string;
  sprintTotal?: number;
  sprintDone?: number;
  summary: string;
}

export function buildQualifying(commitment: Commitment | null, weeklyThroughput: number[]): QualifyingView | null {
  if (!commitment) return null;
  const { source, label, endDate, sprintTotal, sprintDone } = commitment;
  const result = qualify({ committed: commitment.remaining, weeklyThroughput, days: commitment.days });
  const view: QualifyingView = { ...result, source, label, endDate, summary: '' };
  if (sprintTotal !== undefined) view.sprintTotal = sprintTotal;
  if (sprintDone !== undefined) view.sprintDone = sprintDone;
  view.summary = describeQualifyingView(view);
  return view;
}

/** describeQualifying, plus the cases a live sprint adds (all done, out of time). */
export function describeQualifyingView(v: QualifyingView): string {
  const name = v.source === 'sprint' ? `${v.label}: ` : '';
  if (v.committed === 0) return `${name}everything committed is done.`;
  if (v.days === 0) return `${name}window has closed with ${v.committed} item${v.committed === 1 ? '' : 's'} still open.`;
  return name + describeQualifying(v);
}
