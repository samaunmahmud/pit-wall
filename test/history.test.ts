import { describe, expect, it } from 'vitest';
import { itemsAsOf, mergeSnapshots, rebuildSnapshots } from '../src/domain/history';
import type { TelemetrySnapshot, WorkItem } from '../src/domain/types';

const item = (over: Partial<WorkItem>): WorkItem => ({
  key: 'P-1', summary: '', epicKey: 'P-100', statusCategory: 'todo', statusName: 'To Do',
  created: '2026-12-01T09:00:00Z', resolved: null, blockedSince: null, reopenCount: 0, assigneeId: null, ...over,
});
const end = (d: string) => Date.parse(`${d}T23:59:59.999Z`);

describe('itemsAsOf', () => {
  it('drops items not created yet, and counts later-resolved work as open that day', () => {
    const items = [
      item({ key: 'P-1', created: '2026-12-05T10:00:00Z' }),
      item({ key: 'P-2', statusCategory: 'done', statusName: 'Done', resolved: '2026-12-08T10:00:00Z' }),
      item({ key: 'P-3', statusCategory: 'done', statusName: 'Done', resolved: '2026-12-03T10:00:00Z' }),
    ];
    const asOf = itemsAsOf(items, end('2026-12-04'));
    expect(asOf.map((i) => i.key)).toEqual(['P-2', 'P-3']);
    expect(asOf[0]).toMatchObject({ statusCategory: 'in_progress', resolved: null });
    expect(asOf[1]).toMatchObject({ statusCategory: 'done' });
  });

  it('ignores a blocker that started later', () => {
    const [i] = itemsAsOf([item({ statusCategory: 'in_progress', blockedSince: '2026-12-10T00:00:00Z' })], end('2026-12-04'));
    expect(i!.blockedSince).toBeNull();
  });
});

describe('rebuildSnapshots', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const epics = [{ key: 'P-100', summary: 'Epic' }];

  it('builds one snapshot per past day of the window, never today, skipping days before any work', () => {
    const items = [
      item({ key: 'P-1', created: '2026-12-10T08:00:00Z', statusCategory: 'done', resolved: '2026-12-12T08:00:00Z' }),
      item({ key: 'P-2', created: '2026-12-10T08:00:00Z' }),
    ];
    const snaps = rebuildSnapshots({ projectKey: 'P', epics, items, raceStart: '2026-12-01', targetDate: '2027-01-31', now });
    expect(snaps.map((s) => s.date)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
    expect(snaps[0]!.cars[0]!.progress).toBe(0);
    expect(snaps[2]!.cars[0]!.progress).toBe(0.5);
    expect(snaps[0]!.remaining).toBe(2);
  });

  it('is empty without epics or items', () => {
    expect(rebuildSnapshots({ projectKey: 'P', epics: [], items: [item({})], raceStart: '2026-12-01', targetDate: '2027-01-31', now })).toEqual([]);
    expect(rebuildSnapshots({ projectKey: 'P', epics, items: [], raceStart: '2026-12-01', targetDate: '2027-01-31', now })).toEqual([]);
  });
});

describe('mergeSnapshots', () => {
  it('prefers stored snapshots and sorts by date', () => {
    const snap = (date: string, remaining: number): TelemetrySnapshot => ({ date, projectKey: 'P', cars: [], remaining, doneThisWeek: 0 });
    const merged = mergeSnapshots([snap('2026-12-11', 99)], [snap('2026-12-12', 1), snap('2026-12-11', 1), snap('2026-12-10', 1)]);
    expect(merged.map((s) => [s.date, s.remaining])).toEqual([['2026-12-10', 1], ['2026-12-11', 99], ['2026-12-12', 1]]);
  });
});
