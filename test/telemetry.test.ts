import { describe, expect, it } from 'vitest';
import { buildMockData, buildMockRace } from '../src/domain/mockRace';
import { simulateStrategy } from '../src/domain/strategy';
import { computeCarTelemetry } from '../src/domain/telemetry';
import { weeklyThroughputFrom } from '../src/domain/forecast';
import type { WorkItem } from '../src/domain/types';

const now = new Date('2026-11-08T12:00:00Z');

const item = (over: Partial<WorkItem>): WorkItem => ({
  key: 'X-1',
  summary: 's',
  epicKey: 'E-1',
  statusCategory: 'todo',
  statusName: 'To Do',
  created: '2026-10-01T00:00:00Z',
  resolved: null,
  blockedSince: null,
  reopenCount: 0,
  assigneeId: 'a',
  ...over,
});

describe('computeCarTelemetry', () => {
  const opts = { raceStart: '2026-10-08', targetDate: '2026-12-08', now };

  it('reports a clean, on-pace epic as green', () => {
    const items = [
      item({ key: 'A', statusCategory: 'done', resolved: '2026-10-20T00:00:00Z' }),
      item({ key: 'B', statusCategory: 'done', resolved: '2026-10-25T00:00:00Z' }),
      item({ key: 'C', statusCategory: 'in_progress', assigneeId: 'b' }),
    ];
    const [car] = computeCarTelemetry([{ key: 'E-1', summary: 'Epic' }], items, opts);
    expect(car!.state).toBe('green');
    expect(car!.progress).toBeCloseTo(2 / 3);
  });

  it('wears tyres with aging blockers and late scope', () => {
    const items = Array.from({ length: 6 }, (_, i) =>
      item({ key: `K${i}`, blockedSince: '2026-10-28T00:00:00Z', created: '2026-11-01T00:00:00Z' }),
    );
    const [car] = computeCarTelemetry([{ key: 'E-1', summary: 'Epic' }], items, opts);
    expect(car!.tyreWear).toBeGreaterThanOrEqual(70);
    expect(car!.state).toBe('red');
    expect(car!.blockers).toBe(6);
  });
});

describe('mock race', () => {
  it('builds a full race state', () => {
    const race = buildMockRace(now);
    expect(race.cars).toHaveLength(6);
    expect(race.radio.length).toBeGreaterThan(0);
    expect(race.forecast.onTimeProbability).toBeGreaterThanOrEqual(0);
  });

  it('cutting an epic never makes the forecast worse', () => {
    const { items } = buildMockData(now);
    const throughput = weeklyThroughputFrom(items.filter((i) => i.resolved).map((i) => i.resolved!), 12, now);
    const r = simulateStrategy(
      { items, weeklyThroughput: throughput, weeklyScopeGrowth: 1, startDate: now.toISOString(), targetDate: '2026-12-20' },
      { cutEpics: ['PIT-3'] },
    );
    expect(r.daysSavedP85).toBeGreaterThanOrEqual(0);
    expect(r.description).toContain('PIT-3');
  });
});

describe('raceElapsedShare', () => {
  it('is the share of start-to-target gone, clamped', async () => {
    const { raceElapsedShare } = await import('../src/domain/telemetry');
    expect(raceElapsedShare('2026-11-01', '2026-11-11', new Date('2026-11-06T00:00:00Z'))).toBeCloseTo(0.5);
    expect(raceElapsedShare('2026-11-01', '2026-11-11', new Date('2026-10-01T00:00:00Z'))).toBe(0.01);
    expect(raceElapsedShare('2026-11-01', '2026-11-11', new Date('2026-12-01T00:00:00Z'))).toBe(1);
  });
});

describe('engine temp: work concentration', () => {
  const opts = { raceStart: '2026-10-08', targetDate: '2026-12-08', now };
  const epic = [{ key: 'E-1', summary: 'Epic' }];
  const todo = (n: number, assigneeId: string | null) =>
    Array.from({ length: n }, (_, i) => item({ key: `${assigneeId}-${i}`, assigneeId }));

  it('is skipped when one person has all the open work (a single-assignee site reads cool, not 100%)', () => {
    const [car] = computeCarTelemetry(epic, [...todo(6, 'a')], opts);
    expect(car!.engineTemp).toBe(0);
  });

  it('is skipped when nobody is assigned', () => {
    const [car] = computeCarTelemetry(epic, todo(6, null), opts);
    expect(car!.engineTemp).toBe(0);
  });

  it('still heats up when two or more people share the work unevenly', () => {
    const [car] = computeCarTelemetry(epic, [...todo(5, 'a'), ...todo(1, 'b')], opts);
    expect(car!.engineTemp).toBe(Math.round((5 / 6) * 55));
  });
});
