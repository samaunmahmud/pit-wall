import { gaugeLevel, TELEMETRY_LIMITS, tyreWearParts } from './telemetry';
import type { CarTelemetry, CutGain } from './types';
import { plural } from './format';

/**
 * The garage: one epic opened up. Explains which signals put the car on its
 * colour, where its tyre wear comes from, and what to do next, using only the
 * telemetry already on the car. Team-level throughout: nothing names a person.
 */

export type Level = CarTelemetry['state'];
export type FactorKey = 'pace' | 'tyre' | 'blockers' | 'scope' | 'reopens' | 'load';

export interface GarageFactor {
  key: FactorKey;
  level: Level;
  title: string;
  /** Short mono value for the right-hand column. */
  value: string;
  detail: string;
}

export interface TyrePart {
  key: 'blockers' | 'reopens' | 'scope';
  label: string;
  /** Gauge points, rounded. */
  points: number;
}

export interface Garage {
  /** One line: the state and the signal that sets it. */
  summary: string;
  /** Worst first; ties keep the order pace, tyre, blockers, scope, reopens, load. */
  factors: GarageFactor[];
  /** Causes of tyre wear with any points, largest first. */
  tyre: TyrePart[];
  /** Up to three next steps, most useful first. */
  actions: string[];
  /** Site-relative Jira links, or null if the key isn't a plain Jira key (never build JQL from anything else). */
  links: { epic: string; openWork: string } | null;
}

const RANK: Record<Level, number> = { red: 0, amber: 1, green: 2 };
const STATE_WORD: Record<Level, string> = { red: 'Box', amber: 'Watch', green: 'On track' };
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const days = (d: number) => `${Number.isInteger(d) ? d : d.toFixed(1)} day${d === 1 ? '' : 's'}`;
const items = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

/** Site-relative links into Jira for this epic; null for anything that isn't a plain issue key. */
export function garageLinks(epicKey: string): Garage['links'] {
  if (!ISSUE_KEY.test(epicKey)) return null;
  const jql = `parent = ${epicKey} AND statusCategory != Done ORDER BY status DESC, created ASC`;
  return { epic: `/browse/${epicKey}`, openWork: `/issues/?jql=${encodeURIComponent(jql)}` };
}

const listWords = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`);

/**
 * Items ahead (+) or behind (−) the plan line: what's done against what an on-plan
 * epic of this size would have done by now. Null without a plan or work.
 */
export function itemsVsPlan(car: CarTelemetry, elapsed: number | undefined): number | null {
  if (elapsed === undefined || car.total === 0) return null;
  return car.done - Math.round(elapsed * car.total);
}

const vsPlanWords = (n: number) =>
  n === 0 ? 'Level with the plan line.' : `${items(Math.abs(n))} ${n > 0 ? 'ahead of' : 'behind'} the plan line.`;

/** "1 blocker from another team (OPS-1)": open work outside the project that holds the epic up. */
const externalWords = (keys: string[]) =>
  `${plural(keys.length, 'blocker')} from another team (${keys.slice(0, 3).join(', ')}${keys.length > 3 ? ', …' : ''})`;

/**
 * `externalBlockers` are keys of open work in other projects that the epic is
 * blocked by (Teamwork Graph and issue links). They show in the Blocked signal so
 * it agrees with the context line; the forecast and tyre wear are unchanged.
 */
export function buildGarage(car: CarTelemetry, gain?: CutGain, elapsed?: number, externalBlockers: string[] = []): Garage {
  const vsPlan = itemsVsPlan(car, elapsed);
  const reopens = car.reopens ?? 0;
  const churnShare = car.total === 0 ? 0 : car.addedSinceStart / car.total;
  const parts = tyreWearParts({ blockers: car.blockers, oldestBlockerDays: car.oldestBlockerDays, reopens, churnShare });
  const L = TELEMETRY_LIMITS;

  // Pace below the box limit only turns the car red once enough of the race has gone,
  // so it reads red here only when the car itself is red.
  const paceLevel: Level =
    car.pace < L.pace.box && car.state === 'red' ? 'red' : car.pace < L.pace.watch ? 'amber' : 'green';
  // Prefer the race's own elapsed share; older callers can still derive it from pace.
  const raceGone = elapsed ?? (car.pace > 0 && car.progress > 0 ? Math.min(1, car.progress / car.pace) : null);

  const factors: GarageFactor[] = [
    {
      key: 'pace',
      level: paceLevel,
      title: 'Pace',
      value: car.pace.toFixed(2),
      detail:
        car.total === 0 ? 'No work in this epic yet.'
        : car.progress === 0 ? `Nothing finished yet.${vsPlan ? ` ${vsPlanWords(vsPlan)}` : ''}`
        : raceGone === null ? `${pct(car.progress)} done.`
        : `${pct(car.progress)} done with ${pct(raceGone)} of the race gone.${vsPlan === null ? ' 1.00 is on plan.' : ` ${vsPlanWords(vsPlan)}`}`,
    },
    {
      key: 'tyre',
      level: gaugeLevel(car.tyreWear, L.tyreWear),
      title: 'Tyre wear',
      value: String(car.tyreWear),
      detail: `Blockers, reopens and added scope together. Watch at ${L.tyreWear.watch}, box at ${L.tyreWear.box}.`,
    },
    {
      key: 'blockers',
      level: car.blockers >= 3 || car.oldestBlockerDays >= 5 ? 'red' : car.blockers > 0 || externalBlockers.length > 0 ? 'amber' : 'green',
      title: 'Blocked',
      value: String(car.blockers + externalBlockers.length),
      detail:
        car.blockers === 0
          ? externalBlockers.length === 0
            ? 'Nothing blocked.'
            : `No blocked items inside this epic; ${externalWords(externalBlockers)}.`
          : `Oldest has waited ${days(car.oldestBlockerDays)}.${externalBlockers.length ? ` Plus ${externalWords(externalBlockers)}.` : ''}`,
    },
    {
      key: 'scope',
      level: churnShare >= 0.3 ? 'red' : churnShare >= 0.15 ? 'amber' : 'green',
      title: 'Added scope',
      value: `+${car.addedSinceStart}`,
      detail: car.addedSinceStart === 0 ? 'No items added since the start.' : `${pct(churnShare)} of the epic was added after the start.`,
    },
    {
      key: 'reopens',
      level: reopens >= 3 ? 'red' : reopens >= 1 ? 'amber' : 'green',
      title: 'Reopened',
      value: String(reopens),
      detail: reopens === 0 ? 'Nothing was reopened after being done.' : `${items(reopens)} reopened after being done.`,
    },
    {
      key: 'load',
      level: gaugeLevel(car.engineTemp, L.engineTemp),
      title: 'Engine temp',
      value: String(car.engineTemp),
      detail: 'How much of the epic is started at once, and how bunched the open work is. Team-level, never per person.',
    },
  ];
  // A factor never reads worse than its car, the same rule as the tower gauges vs their row.
  for (const f of factors) if (RANK[f.level] < RANK[car.state]) f.level = car.state;
  factors.sort((a, b) => RANK[a.level] - RANK[b.level]);

  const tyre: TyrePart[] = (
    [
      { key: 'blockers', label: 'Blockers and their age', points: Math.round(parts.blockers) },
      { key: 'scope', label: 'Scope added mid-race', points: Math.round(parts.scope) },
      { key: 'reopens', label: 'Reopened items', points: Math.round(parts.reopens) },
    ] as TyrePart[]
  )
    .filter((p) => p.points > 0)
    .sort((a, b) => b.points - a.points);

  const level = (k: FactorKey) => factors.find((f) => f.key === k)!.level;
  const actions: string[] = [];
  if (car.blockers > 0) actions.push(`Clear the oldest blocker first: it has waited ${days(car.oldestBlockerDays)}.`);
  if (level('scope') !== 'green') actions.push(`Freeze new scope on ${car.epicKey}: ${items(car.addedSinceStart)} joined after the start.`);
  if (level('load') !== 'green') actions.push('Finish before starting: too much is in progress at once for the people on it.');
  if (reopens > 0) actions.push(`Find out why ${items(reopens)} came back before more go out.`);
  if (level('pace') !== 'green' && gain) {
    actions.push(
      gain.daysGainedP85 > 0
        ? `Boxing it (${items(gain.openItems)} open) brings the P85 finish ${days(gain.daysGainedP85)} earlier.`
        : 'Cutting it alone doesn’t move the P85 finish; blockers and scope are the better levers.',
    );
  }
  if (actions.length === 0) actions.push('Nothing to do. Leave it in clean air.');

  const drivers = factors.filter((f) => f.level === car.state && car.state !== 'green').map((f) => f.title.toLowerCase());
  const summary = drivers.length
    ? `${STATE_WORD[car.state]}, driven by ${listWords(drivers)}.`
    : car.state === 'green' ? 'On track: every signal inside its limits.' : `${STATE_WORD[car.state]}.`;

  return { summary, factors, tyre, actions: actions.slice(0, 3), links: garageLinks(car.epicKey) };
}
