import { describe, expect, it } from 'vitest';
import { buildQualifying, pickCommitment } from '../src/domain/qualifying';
import { MAX_TYRE_TREND_CALLS, qualifyingRadioCall, tyreTrendRadioCalls } from '../src/domain/radio';
import { buildMockRace, buildMockSnapshots } from '../src/domain/mockRace';
import { buildTrends, type CarTrend, type RaceTrends } from '../src/domain/trends';
import type { CarTelemetry } from '../src/domain/types';

const NOW = new Date('2026-11-10T15:00:00Z');

function car(epicKey: string, tyreWear: number): CarTelemetry {
  return {
    epicKey,
    name: `Epic ${epicKey}`,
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
  };
}

function trend(epicKey: string, direction: CarTrend['tyreDirection'], delta: number, spanDays = 3): CarTrend {
  return { epicKey, points: [], tyreDirection: direction, tyreDelta: delta, tyreSpanDays: spanDays };
}

describe('tyreTrendRadioCalls', () => {
  it('calls rising tyre wear with the delta, span and current wear', () => {
    const calls = tyreTrendRadioCalls([car('PIT-1', 62)], { 'PIT-1': trend('PIT-1', 'rising', 18) }, NOW);
    expect(calls).toEqual([
      {
        id: 'radio-tyre-trend-PIT-1',
        priority: 'warning',
        epicKey: 'PIT-1',
        createdAt: NOW.toISOString(),
        message: 'Epic PIT-1: tyre wear up 18 in 3 days, now 62. Degradation building: check blockers, reopens and added scope.',
      },
    ]);
  });

  it('says "1 day" in the singular', () => {
    const [c] = tyreTrendRadioCalls([car('PIT-1', 40)], { 'PIT-1': trend('PIT-1', 'rising', 12, 1) }, NOW);
    expect(c!.message).toContain('up 12 in 1 day,');
  });

  it('stays quiet for steady, falling, missing or zero-span trends', () => {
    const cars = ['A', 'B', 'C', 'D'].map((k) => car(k, 50));
    const trends: RaceTrends = {
      A: trend('A', 'steady', 4),
      B: trend('B', 'falling', -15),
      D: trend('D', 'rising', 20, 0),
    };
    expect(tyreTrendRadioCalls(cars, trends, NOW)).toEqual([]);
  });

  it('keeps only the worst rises, biggest first, ties by key', () => {
    const cars = ['C', 'B', 'A'].map((k) => car(k, 50));
    const trends: RaceTrends = {
      A: trend('A', 'rising', 15),
      B: trend('B', 'rising', 30),
      C: trend('C', 'rising', 15),
    };
    const calls = tyreTrendRadioCalls(cars, trends, NOW);
    expect(calls).toHaveLength(MAX_TYRE_TREND_CALLS);
    expect(calls.map((c) => c.epicKey)).toEqual(['B', 'A']);
  });

  it('fires for the worn cars in the mock race history', () => {
    const race = buildMockRace(NOW);
    const trends = buildTrends(buildMockSnapshots(race.cars, NOW), race.cars, NOW);
    const calls = tyreTrendRadioCalls(race.cars, trends, NOW);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(trends[c.epicKey!]!.tyreDirection).toBe('rising');
  });
});

describe('qualifyingRadioCall', () => {
  const NOW = new Date('2026-11-13T12:00:00Z');
  const view = (committed: number, throughput: number[]) =>
    buildQualifying(pickCommitment(null, { items: committed, days: 14 }, NOW), throughput);

  it('stays quiet for a safe commitment or none at all', () => {
    expect(qualifyingRadioCall(view(10, [5, 5]), NOW)).toBeNull();
    expect(qualifyingRadioCall(null, NOW)).toBeNull();
  });

  it('boxes an over-commitment with the safe number', () => {
    const call = qualifyingRadioCall(view(14, [5, 5]), NOW)!;
    expect(call.priority).toBe('box');
    expect(call.message).toContain('commit to 10');
  });

  it('does not shout about a commitment there is no history to judge', () => {
    expect(qualifyingRadioCall(view(10, [0, 0]), NOW)).toBeNull();
  });
});

describe('mock race qualifying', () => {
  it('uses the board sprint, and the setup fallback when there is none', () => {
    expect(buildMockRace(NOW).qualifying).toMatchObject({ source: 'sprint', label: 'PIT Sprint 7' });
    expect(buildMockRace(NOW, undefined, 'no_sprint').qualifying).toMatchObject({ source: 'setup', committed: 12 });
  });
});

describe('radio wording', () => {
  it('uses the singular for one item, one blocker and one day', async () => {
    const { generateRadioCalls } = await import('../src/domain/radio');
    const car = {
      epicKey: 'PIT-9', name: 'Fraud signals', progress: 0.3, pace: 0.5, tyreWear: 80, engineTemp: 20,
      state: 'red', blockers: 1, oldestBlockerDays: 1, addedSinceStart: 1, reopens: 0, total: 10, done: 3,
    } as unknown as import('../src/domain/types').CarTelemetry;
    const calls = generateRadioCalls([car], null as never, new Date('2026-12-17T12:00:00Z'), { forecastReliable: false });
    const msg = calls.find((c) => c.epicKey === 'PIT-9')!.message;
    expect(msg).toContain('1 blocker, oldest 1 day;');
    expect(msg).toContain('1 item added since lights out');
    expect(msg).not.toMatch(/\b1 (items|blockers|days)\b/);
  });
});
