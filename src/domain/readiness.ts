import type { Epic, RaceNotice, WorkItem } from './types';

/**
 * Decides whether a project has enough data to race, and says what's missing.
 * Pure, so the UI, the resolvers and the Rovo actions all report the same thing.
 */

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Fewer active weeks than this and the forecast is shown, but flagged low-confidence. */
export const MIN_ACTIVE_WEEKS = 3;

export interface ReadinessInput {
  epics: Epic[];
  items: WorkItem[];
  /** Weekly completed counts over the throughput window, oldest first. */
  throughput: number[];
  /** True when the project was too big to load whole and only the newest items were read. */
  truncated?: boolean;
}

export function assessRace({ epics, items, throughput, truncated = false }: ReadinessInput): RaceNotice[] {
  if (epics.length === 0) {
    return [{
      code: 'no_epics',
      severity: 'blocking',
      title: 'No cars on the grid',
      detail: 'This project has no epics yet. Each epic is a car on track: create epics and add work items under them.',
    }];
  }

  const epicKeys = new Set(epics.map((e) => e.key));
  const linked = items.filter((i) => i.epicKey && epicKeys.has(i.epicKey));
  if (linked.length === 0) {
    return [{
      code: 'no_work',
      severity: 'blocking',
      title: 'Cars are in the garage',
      detail: `${epics.length} epic${epics.length === 1 ? '' : 's'} found, but no work items are linked to them. Add stories or tasks under your epics to start the race.`,
    }];
  }

  const notices: RaceNotice[] = [];
  const remaining = items.filter((i) => i.statusCategory !== 'done').length;
  const weeks = throughput.length;
  const activeWeeks = throughput.filter((n) => n > 0).length;

  if (remaining === 0) {
    notices.push({
      code: 'chequered_flag',
      severity: 'info',
      title: 'Chequered flag',
      detail: 'Every work item is done. Set up the next race when the new release starts.',
    });
  } else if (activeWeeks === 0) {
    notices.push({
      code: 'no_history',
      severity: 'warning',
      title: 'No lap times yet',
      detail: `${weeks === 0 ? 'Nothing has been completed yet' : `Nothing was completed in the last ${plural(weeks, 'week')}`}, so there's no pace to forecast from. The finish forecast appears once work starts closing, or widen the throughput window in race setup.`,
    });
  } else if (activeWeeks < MIN_ACTIVE_WEEKS) {
    notices.push({
      code: 'thin_history',
      severity: 'warning',
      title: 'Low-confidence forecast',
      detail:
        activeWeeks === weeks
          ? `This project only has ${plural(weeks, 'week')} of history so far. Treat the dates as rough until more work is finished.`
          : `Only ${activeWeeks} of the last ${plural(weeks, 'week')} had completed work. Treat the dates as rough until more work is finished.`,
    });
  }

  if (truncated) {
    notices.push({
      code: 'partial_data',
      severity: 'warning',
      title: 'Big project: newest work only',
      detail: `This project has more work items than Pit Wall reads in one go, so it loaded the newest ${items.length.toLocaleString('en-GB')}. Older items are usually long finished, so pace and the forecast hold, but epics that started long ago may show less progress than they have.`,
    });
  }

  const unlinked = items.length - linked.length;
  if (unlinked > 0) {
    notices.push({
      code: 'unlinked_work',
      severity: 'info',
      title: 'Work off track',
      detail: `${unlinked} work item${unlinked === 1 ? ' sits' : 's sit'} outside any epic. ${unlinked === 1 ? 'It counts' : 'They count'} toward the finish forecast but ${unlinked === 1 ? "doesn't" : "don't"} appear as a car.`,
    });
  }

  return notices;
}

/** True when there's nothing to put on track at all. */
export const isBlocked = (notices: RaceNotice[]) => notices.some((n) => n.severity === 'blocking');

/** False when the forecast dates would be meaningless (no completed work to learn from). */
export const hasReliableForecast = (notices: RaceNotice[]) =>
  !notices.some((n) => n.severity === 'blocking' || n.code === 'no_history');
