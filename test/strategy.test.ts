import { describe, expect, it } from 'vitest';
import { monteCarloForecast, toDatedForecast } from '../src/domain/forecast';
import { buildMockRace } from '../src/domain/mockRace';
import { epicCutGains, simulateStrategy } from '../src/domain/strategy';
import type { WorkItem } from '../src/domain/types';

const START = '2026-11-20T09:00:00Z';

function items(epic: string, open: number, done = 0): WorkItem[] {
  return Array.from({ length: open + done }, (_, n) => ({
    key: `${epic}-${n}`,
    summary: 's',
    epicKey: epic,
    statusCategory: n < done ? 'done' : 'todo',
    statusName: n < done ? 'Done' : 'To Do',
    created: '2026-10-01T00:00:00Z',
    resolved: n < done ? '2026-11-01T00:00:00Z' : null,
    blockedSince: null,
    reopenCount: 0,
    assigneeId: null,
    labels: [],
  })) as WorkItem[];
}

const ctx = (all: WorkItem[]) => ({ items: all, weeklyThroughput: [5, 4, 6, 5], weeklyScopeGrowth: 0, startDate: START });

describe('epicCutGains', () => {
  it('gives the biggest epic the biggest gain, in days', () => {
    const gains = epicCutGains(ctx([...items('A', 30), ...items('B', 5), ...items('C', 1)]), ['A', 'B', 'C']);
    expect(gains.map((g) => g.epicKey)).toEqual(['A', 'B', 'C']);
    expect(gains[0]!.daysGainedP85).toBeGreaterThan(gains[2]!.daysGainedP85);
    for (const g of gains) expect(Number.isInteger(g.daysGainedP85)).toBe(true);
    expect(gains[0]!.openItems).toBe(30);
  });

  it('matches a full strategy simulation of the same cut', () => {
    const all = [...items('A', 20), ...items('B', 12)];
    const [b] = epicCutGains(ctx(all), ['B']);
    const r = simulateStrategy(ctx(all), { cutEpics: ['B'] });
    expect(b!.daysGainedP85).toBe(r.daysSavedP85);
  });

  it('skips epics with no open work, unknown keys and duplicates', () => {
    const gains = epicCutGains(ctx([...items('A', 10), ...items('D', 0, 4)]), ['A', 'A', 'D', 'Z']);
    expect(gains.map((g) => g.epicKey)).toEqual(['A']);
  });

  it('never reports a negative gain', () => {
    const gains = epicCutGains({ ...ctx(items('A', 3)), weeklyThroughput: [0, 0] }, ['A']);
    expect(gains[0]!.daysGainedP85).toBeGreaterThanOrEqual(0);
  });
});

describe('strategy baseline', () => {
  it('uses the same seed as the race forecast, so before = the hero number', () => {
    const all = [...items('A', 20), ...items('B', 12)];
    const race = toDatedForecast(monteCarloForecast({ weeklyThroughput: [5, 4, 6, 5], remaining: 32, weeklyScopeGrowth: 0 }), START, '2027-01-10');
    const r = simulateStrategy({ ...ctx(all), targetDate: '2027-01-10' }, { cutEpics: ['B'] });
    expect(r.baseline.p85Date).toBe(race.p85Date);
    expect(r.baseline.onTimeProbability).toBe(race.onTimeProbability);
  });

  it('mock race carries cut gains for every epic with open work', () => {
    const race = buildMockRace(new Date('2026-11-20T09:00:00Z'));
    expect(race.cutGains.length).toBeGreaterThan(0);
    expect(race.cutGains.some((g) => g.daysGainedP85 > 0)).toBe(true);
  });
});
