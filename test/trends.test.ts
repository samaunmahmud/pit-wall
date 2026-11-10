import { describe, expect, it } from 'vitest';
import { buildMockRace, buildMockSnapshots } from '../src/domain/mockRace';
import { buildTrends, describeTyreTrend, trendWindow, tyreTrend, type TrendPoint } from '../src/domain/trends';
import type { CarTelemetry, TelemetrySnapshot } from '../src/domain/types';

const NOW = new Date('2026-11-10T15:00:00Z');

function car(epicKey: string, tyreWear: number, extra: Partial<CarTelemetry> = {}): CarTelemetry {
  return {
    epicKey,
    name: epicKey,
    total: 10,
    done: 5,
    inProgress: 2,
    progress: 0.5,
    pace: 1,
    tyreWear,
    engineTemp: 30,
    blockers: 0,
    oldestBlockerDays: 0,
    addedSinceStart: 0,
    state: 'green',
    ...extra,
  };
}

const snap = (date: string, cars: CarTelemetry[]): TelemetrySnapshot => ({
  date,
  projectKey: 'PIT',
  cars,
  remaining: 0,
  doneThisWeek: 0,
});

const pts = (wear: Array<[string, number]>): TrendPoint[] =>
  wear.map(([date, tyreWear]) => ({ date, tyreWear, progress: 0, pace: 1, engineTemp: 0 }));

describe('trendWindow', () => {
  it('lists 14 UTC days ending today, oldest first', () => {
    const w = trendWindow(NOW);
    expect(w).toHaveLength(14);
    expect(w[0]).toBe('2026-10-28');
    expect(w.at(-1)).toBe('2026-11-10');
  });
});

describe('tyreTrend', () => {
  it('is steady with a single point', () => {
    expect(tyreTrend(pts([['2026-11-10', 80]]))).toEqual({ direction: 'steady', delta: 0, spanDays: 0 });
  });

  it('compares against the point three back', () => {
    const t = tyreTrend(pts([['2026-11-05', 0], ['2026-11-07', 30], ['2026-11-08', 35], ['2026-11-09', 38], ['2026-11-10', 42]]));
    expect(t).toEqual({ direction: 'rising', delta: 12, spanDays: 3 });
  });

  it('reports the real calendar span when days are missing', () => {
    expect(tyreTrend(pts([['2026-11-03', 60], ['2026-11-10', 40]]))).toEqual({ direction: 'falling', delta: -20, spanDays: 7 });
  });

  it('treats moves under the threshold as noise', () => {
    expect(tyreTrend(pts([['2026-11-09', 40], ['2026-11-10', 49]])).direction).toBe('steady');
  });
});

describe('buildTrends', () => {
  it('appends live telemetry as today and ignores an earlier snapshot from today', () => {
    const trends = buildTrends(
      [snap('2026-11-08', [car('PIT-1', 20)]), snap('2026-11-10', [car('PIT-1', 99)])],
      [car('PIT-1', 35)],
      NOW,
    );
    expect(trends['PIT-1']!.points.map((p) => [p.date, p.tyreWear])).toEqual([
      ['2026-11-08', 20],
      ['2026-11-10', 35],
    ]);
    expect(trends['PIT-1']!.tyreDirection).toBe('rising');
  });

  it('drops snapshots outside the window and epics no longer on track', () => {
    const trends = buildTrends(
      [snap('2026-10-01', [car('PIT-1', 5)]), snap('2026-11-09', [car('PIT-1', 30), car('PIT-GONE', 50)])],
      [car('PIT-1', 30)],
      NOW,
    );
    expect(Object.keys(trends)).toEqual(['PIT-1']);
    expect(trends['PIT-1']!.points).toHaveLength(2);
  });

  it('sorts out-of-order snapshots and tolerates a snapshot without cars', () => {
    const broken = { ...snap('2026-11-07', []), cars: undefined } as unknown as TelemetrySnapshot;
    const trends = buildTrends(
      [snap('2026-11-09', [car('PIT-1', 3)]), broken, snap('2026-11-05', [car('PIT-1', 1)])],
      [car('PIT-1', 4)],
      NOW,
    );
    expect(trends['PIT-1']!.points.map((p) => p.date)).toEqual(['2026-11-05', '2026-11-09', '2026-11-10']);
  });

  it('gives a new car a one-point trend with no history', () => {
    const t = buildTrends([], [car('PIT-1', 50)], NOW)['PIT-1']!;
    expect(t.points).toHaveLength(1);
    expect(describeTyreTrend(t)).toBe('No tyre history yet');
  });
});

describe('describeTyreTrend', () => {
  it('says what changed in words, not just colour', () => {
    const trends = buildTrends([snap('2026-11-09', [car('PIT-1', 10)])], [car('PIT-1', 25)], NOW);
    expect(describeTyreTrend(trends['PIT-1']!)).toBe('Tyre wear up 15 in 1 day');
  });
});

describe('mock snapshots', () => {
  it('show worn cars getting worse and healthy cars not', () => {
    const race = buildMockRace(NOW);
    const trends = buildTrends(buildMockSnapshots(race.cars, NOW), race.cars, NOW);
    for (const c of race.cars) {
      expect(trends[c.epicKey]!.points.length).toBeGreaterThan(10);
      if (c.tyreWear >= 60) expect(trends[c.epicKey]!.tyreDirection).toBe('rising');
      if (c.tyreWear < 35) expect(trends[c.epicKey]!.tyreDirection).not.toBe('rising');
    }
    expect(race.cars.some((c) => c.tyreWear >= 60)).toBe(true);
  });

  it('are deterministic and empty for scenarios with no history', () => {
    const race = buildMockRace(NOW);
    expect(buildMockSnapshots(race.cars, NOW)).toEqual(buildMockSnapshots(race.cars, NOW));
    expect(buildMockSnapshots(race.cars, NOW, 'no_history')).toEqual([]);
  });
});
