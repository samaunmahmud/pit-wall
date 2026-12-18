import { TELEMETRY_LIMITS } from './telemetry';

/**
 * Plain-English meaning of every racing word on the wall, for the hover and
 * focus tooltips. The thresholds come from TELEMETRY_LIMITS, so a tooltip can
 * never disagree with the colour of the gauge it explains.
 */

export type GlossaryTerm =
  | 'tower'
  | 'circuit'
  | 'radio'
  | 'strategy'
  | 'qualifying'
  | 'pace'
  | 'tyre'
  | 'engineTemp'
  | 'box'
  | 'finishWindow'
  | 'engineerCall'
  | 'garage'
  | 'flags';

export interface GlossaryEntry {
  /** The word as the wall shows it. */
  term: string;
  /** What it means for the delivery, one or two short sentences, no racing words left unexplained. */
  meaning: string;
}

const { pace, tyreWear, engineTemp } = TELEMETRY_LIMITS;
const pct = (n: number) => `${Math.round(n * 100)}%`;

export const GLOSSARY: Record<GlossaryTerm, GlossaryEntry> = {
  tower: {
    term: 'Timing tower',
    meaning: 'Every epic in the release, ordered by how much of its work is done.',
  },
  circuit: {
    term: 'Circuit',
    meaning: 'Each epic is a car; one lap is all of its work. The ghost car is the plan: where an epic on schedule would be today. Plates show the selected car and cars to box; point at any car for its name.',
  },
  radio: {
    term: 'Team radio',
    meaning: 'Alerts worked out from your Jira data: what changed, and which epic needs attention first.',
  },
  strategy: {
    term: 'Strategy call',
    meaning: 'A what-if. Drop epics from the release or change team capacity, and the forecast reruns 10,000 times to show the new finish.',
  },
  qualifying: {
    term: 'Qualifying',
    meaning: 'Can the team finish what this sprint has committed to, at its real pace? Checked against recent weekly throughput.',
  },
  pace: {
    term: 'Pace',
    meaning: `Progress against the plan line. 1.00 is on schedule; under ${pace.watch.toFixed(2)} needs watching, under ${pace.box.toFixed(2)} needs action once ${pct(pace.boxAfterElapsed)} of the race has gone.`,
  },
  tyre: {
    term: 'Tyre wear',
    meaning: `Friction on an epic, 0 to 100: blocked items and how long they've waited, reopened items, and work added after the start. Watch from ${tyreWear.watch}, act from ${tyreWear.box}.`,
  },
  engineTemp: {
    term: 'Engine temp',
    meaning: `Pressure on the team from too much work in progress at once, 0 to 100. Team-level only, never about one person. Watch from ${engineTemp.watch}, act from ${engineTemp.box}.`,
  },
  box: {
    term: 'Box',
    meaning: 'Act now. In strategy, boxing an epic means taking it out of this release (moving its sprint work to the next sprint) to protect the date.',
  },
  finishWindow: {
    term: 'Finish window',
    meaning: 'When the release is likely to finish, from 10,000 simulated races. P50: half finish by then. P85: 85 in 100 do, the date to commit to. P95: almost all.',
  },
  garage: {
    term: 'Garage',
    meaning: 'One epic opened up: what is slowing it, where the friction comes from and what to do next. You can box the epic from here.',
  },
  flags: {
    term: 'Flags',
    meaning: "How serious a notice is. A red flag means there is no forecast until it is fixed; a yellow flag means the numbers are shown but need care.",
  },
  engineerCall: {
    term: "Engineer's call",
    meaning: 'The single most urgent thing to do right now, picked from all the radio alerts.',
  },
};
