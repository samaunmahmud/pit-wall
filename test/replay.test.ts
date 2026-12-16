import { describe, expect, it } from 'vitest';
import { replayFrames } from '../src/domain/replay';
import type { CarTelemetry, TelemetrySnapshot } from '../src/domain/types';

const NOW = new Date('2026-11-25T14:00:00Z');
const car = (epicKey: string, progress: number): CarTelemetry => ({
  epicKey, name: epicKey, total: 10, done: Math.round(progress * 10), inProgress: 0, progress, pace: 1,
  tyreWear: 0, engineTemp: 0, blockers: 0, oldestBlockerDays: 0, addedSinceStart: 0, state: 'green',
});
const snap = (date: string, cars: CarTelemetry[]): TelemetrySnapshot => ({ date, projectKey: 'PIT', cars, remaining: 0, doneThisWeek: 0 });

describe('replayFrames', () => {
  const live = [car('PIT-1', 0.6), car('PIT-2', 0.3)];
  it('steps through snapshot days in order and ends on the live race', () => {
    const f = replayFrames([snap('2026-11-20', [car('PIT-1', 0.4), car('PIT-2', 0.2)]), snap('2026-11-18', [car('PIT-1', 0.3)])], live, NOW);
    expect(f.map((x) => x.date)).toEqual(['2026-11-18', '2026-11-20', '2026-11-25']);
    expect(f.at(-1)).toMatchObject({ live: true, cars: live });
    expect(f[1]!.cars.map((c) => c.progress)).toEqual([0.4, 0.2]);
  });
  it('keeps the live car order and puts epics missing that day on the grid', () => {
    const f = replayFrames([snap('2026-11-18', [car('PIT-2', 0.1), car('PIT-9', 0.9)])], live, NOW);
    expect(f[0]!.cars.map((c) => [c.epicKey, c.progress])).toEqual([['PIT-1', 0], ['PIT-2', 0.1]]);
  });
  it('ignores snapshots outside the window and today\'s, and needs history to replay', () => {
    expect(replayFrames([snap('2026-10-01', live), snap('2026-11-25', live)], live, NOW)).toEqual([]);
    expect(replayFrames([], live, NOW)).toEqual([]);
  });
  it('moves the ghost with the date', () => {
    const plan = { raceStart: '2026-11-15', targetDate: '2026-12-05', elapsed: 0.52 };
    const f = replayFrames([snap('2026-11-20', live)], live, NOW, plan);
    expect(f[0]!.elapsed).toBeCloseTo(5.5 / 20);
    expect(f[1]!.elapsed).toBe(0.52);
  });
});

describe('replayRadio', () => {
  it('raises a call on the day an epic gets worse, and only then', async () => {
    const { buildDemoRace, demoSnapshots } = await import('../src/domain/demoRace');
    const { replayFrames: frames, replayRadio } = await import('../src/domain/replay');
    const now = new Date('2026-12-16T12:00:00Z');
    const race = buildDemoRace('A', now);
    const f = frames(demoSnapshots('A', now), race.cars, now, race.plan);
    const calls = replayRadio(f);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      const car = f[c.frame]!.cars.find((x) => x.epicKey === c.epicKey)!;
      expect(car.state).not.toBe('green');
      expect(c.createdAt.slice(0, 10)).toBe(f[c.frame]!.date);
    }
    // Each epic is called at most once per state it reached.
    expect(new Set(calls.map((c) => c.id)).size).toBe(calls.length);
    expect(calls.some((c) => c.priority === 'box' && c.epicKey === 'DEMO-1' && c.frame > 0)).toBe(true);
  });
});
