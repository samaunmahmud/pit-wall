import { describe, expect, it } from 'vitest';
import { describeStrategy, findStrategy } from '../src/domain/optimiser';
import type { StrategyContext } from '../src/domain/strategy';
import type { WorkItem } from '../src/domain/types';

const open = (epicKey: string, n: number): WorkItem[] =>
  Array.from({ length: n }, (_, i) => ({
    key: `${epicKey}-${i}`, summary: '', epicKey, statusCategory: 'todo', statusName: 'To Do',
    created: '2026-11-01T00:00:00Z', resolved: null, blockedSince: null, reopenCount: 0, assigneeId: null,
  }));
const START = '2026-12-16T00:00:00Z';
const ctx = (items: WorkItem[], targetDate?: string): StrategyContext => ({
  items, weeklyThroughput: [8, 10, 12, 10], weeklyScopeGrowth: 0, startDate: START, targetDate,
});

describe('findStrategy', () => {
  it('needs a target date', () => {
    expect(findStrategy(ctx(open('A', 10))).verdict).toBe('no_target');
  });

  it('says no change is needed when the date is already safe', () => {
    const r = findStrategy(ctx(open('A', 10), '2027-03-01'));
    expect(r.verdict).toBe('on_course');
    expect(describeStrategy(r)).toMatch(/No change needed/);
  });

  it('picks the cheapest lever that reaches the safe bar', () => {
    // 50 items at ~10/week is about 5 weeks; the target is 4 weeks out.
    const items = [...open('BIG', 20), ...open('SMALL', 12), ...open('C', 18)];
    const r = findStrategy(ctx(items, '2027-01-13'));
    expect(r.verdict).toBe('found');
    expect(r.best!.onTime).toBeGreaterThanOrEqual(0.85);
    expect(r.result!.scenario.onTimeProbability).toBe(r.best!.onTime);
    // Nothing cheaper also reaches the bar.
    expect(r.best!.cost).toBeLessThanOrEqual(20);
    expect(r.tried).toBeGreaterThan(5);
    expect(describeStrategy(r)).toMatch(/on-time chance goes from \d+% to \d+%/);
  });

  it('only boxes the epics it is allowed to, and never a tiny one', () => {
    const items = [...open('BIG', 20), ...open('SMALL', 12), ...open('C', 18), ...open('TINY', 2)];
    const r = findStrategy(ctx(items, '2027-01-13'), new Set(['BIG']));
    for (const k of r.best?.scenario.cutEpics ?? []) expect(k).toBe('BIG');
    const all = findStrategy(ctx(items, '2027-01-13'));
    expect(all.best?.scenario.cutEpics ?? []).not.toContain('TINY');
  });

  it('is out of reach when nothing gets there, and says the date needs a conversation', () => {
    const items = [...open('A', 60), ...open('B', 60), ...open('C', 60)];
    const r = findStrategy(ctx(items, '2026-12-30'));
    expect(r.verdict).toBe('out_of_reach');
    expect(describeStrategy(r)).toMatch(/date/);
  });
});
