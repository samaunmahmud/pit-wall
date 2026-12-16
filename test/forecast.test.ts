import { describe, expect, it } from 'vitest';
import {
  addDays,
  SCOPE_GROWTH_DAMPING,
  monteCarloForecast,
  raceStartCutoff,
  throughputWindowWeeks,
  toDatedForecast,
  weeklyScopeGrowth,
  weeklyThroughputFrom,
  weeklyThroughputSamples,
  MIN_DAYS_IN_PARTIAL_WEEK,
} from '../src/domain/forecast';

describe('monteCarloForecast', () => {
  it('finishes immediately when nothing remains', () => {
    const r = monteCarloForecast({ weeklyThroughput: [3, 4], remaining: 0 });
    expect(r.p50Weeks).toBe(0);
    expect(r.dnfRate).toBe(0);
  });

  it('is exact for constant throughput', () => {
    const r = monteCarloForecast({ weeklyThroughput: [5, 5, 5], remaining: 20, trials: 500 });
    expect(r.p50Weeks).toBe(4);
    expect(r.p95Weeks).toBe(4);
  });

  it('orders percentiles p50 <= p85 <= p95', () => {
    const r = monteCarloForecast({ weeklyThroughput: [0, 2, 3, 8, 4, 1, 6], remaining: 60 });
    expect(r.p50Weeks).toBeLessThanOrEqual(r.p85Weeks);
    expect(r.p85Weeks).toBeLessThanOrEqual(r.p95Weeks);
  });

  it('is reproducible with the same seed', () => {
    const input = { weeklyThroughput: [1, 4, 7, 2], remaining: 40, seed: 99 };
    expect(monteCarloForecast(input)).toEqual(monteCarloForecast(input));
  });

  it('never finishes with zero throughput history', () => {
    const r = monteCarloForecast({ weeklyThroughput: [0, 0, 0], remaining: 10, trials: 100, maxWeeks: 20 });
    expect(r.dnfRate).toBe(1);
  });

  it('extra capacity finishes sooner, scope growth finishes later', () => {
    const base = { weeklyThroughput: [3, 5, 4, 6, 2], remaining: 50 };
    const a = monteCarloForecast(base);
    expect(monteCarloForecast({ ...base, capacityFactor: 1.5 }).p85Weeks).toBeLessThan(a.p85Weeks);
    expect(monteCarloForecast({ ...base, weeklyScopeGrowth: 2 }).p85Weeks).toBeGreaterThan(a.p85Weeks);
  });
});

describe('toDatedForecast', () => {
  it('computes dates and on-time probability', () => {
    const r = monteCarloForecast({ weeklyThroughput: [5], remaining: 20, trials: 100 });
    const d = toDatedForecast(r, '2026-11-02', '2026-12-31');
    expect(d.p50Date).toBe('2026-11-30');
    expect(d.onTimeProbability).toBe(1);
    expect(toDatedForecast(r, '2026-11-02', '2026-11-20').onTimeProbability).toBe(0);
  });

  it('counts a finish on the target date as on time whatever the hour', () => {
    const r = monteCarloForecast({ weeklyThroughput: [5], remaining: 20, trials: 100 });
    // Four weeks from 2 Nov is 30 Nov, the same day as P50.
    for (const start of ['2026-11-02', '2026-11-02T00:00:00.000Z', '2026-11-02T14:09:00.000Z', '2026-11-02T23:59:00.000Z']) {
      const d = toDatedForecast(r, start, '2026-11-30');
      expect(d.p50Date).toBe('2026-11-30');
      expect(d.onTimeProbability).toBe(1);
    }
  });
});

describe('weeklyThroughputFrom', () => {
  it('buckets resolutions into weeks, oldest first', () => {
    const now = new Date('2026-11-08T12:00:00Z');
    const counts = weeklyThroughputFrom(
      ['2026-11-07T00:00:00Z', '2026-11-06T00:00:00Z', '2026-10-30T00:00:00Z', '2026-01-01T00:00:00Z'],
      3,
      now,
    );
    expect(counts).toEqual([0, 1, 2]);
  });
});

describe('throughputWindowWeeks', () => {
  const now = new Date('2026-11-13T12:00:00Z');

  it('cuts the window back to the age of the project', () => {
    // First item five days old: one week of history, not eleven empty weeks plus one.
    expect(throughputWindowWeeks(['2026-11-08T09:00:00Z', '2026-11-10T09:00:00Z'], 12, now)).toBe(1);
    expect(throughputWindowWeeks(['2026-10-20T09:00:00Z'], 12, now)).toBe(4);
  });

  it('never exceeds the race setup window', () => {
    expect(throughputWindowWeeks(['2025-01-01T00:00:00Z'], 12, now)).toBe(12);
  });

  it('keeps the setup window when there are no usable dates', () => {
    expect(throughputWindowWeeks([], 12, now)).toBe(12);
    expect(throughputWindowWeeks(['not a date'], 12, now)).toBe(12);
  });

  it('gives a young project a forecast that matches its real pace', () => {
    const created = ['2026-11-02T00:00:00Z']; // 11.5 days old: two weeks
    const resolved = ['2026-11-12T00:00:00Z', '2026-11-11T00:00:00Z', '2026-11-04T00:00:00Z', '2026-11-03T00:00:00Z'];
    const weeks = throughputWindowWeeks(created, 12, now);
    expect(weeklyThroughputFrom(resolved, weeks, now)).toEqual([2, 2]);
  });
});

describe('weeklyScopeGrowth', () => {
  const now = new Date('2026-12-02T16:00:00Z');
  const backlog = Array.from({ length: 128 }, () => '2026-11-09T21:07:00Z');

  it('does not count the backlog the race started with as growth (live PIT, 2 Dec)', () => {
    const added = ['2026-11-10T09:00:00Z', '2026-11-16T09:00:00Z', '2026-11-26T09:00:00Z'];
    // Race starts after the seed: only the 3 later items are new scope, over ~3.2 weeks.
    const g = weeklyScopeGrowth([...backlog, ...added], '2026-11-10T00:00:00Z', 12, now);
    expect(g).toBeCloseTo((3 / (22.67 / 7)) * SCOPE_GROWTH_DAMPING, 2);
    expect(g).toBeLessThan(1);
  });

  it('counts nothing created on or before the race start', () => {
    expect(weeklyScopeGrowth(backlog, '2026-11-09T21:07:00Z', 12, now)).toBe(0);
  });

  it('takes the rate over the weeks since the start, capped at the window', () => {
    // Started a year ago, window 4 weeks: 8 items in the last 4 weeks -> 2/week, damped.
    const recent = Array.from({ length: 8 }, (_, i) => `2026-11-${String(10 + i).padStart(2, '0')}T00:00:00Z`);
    const old = ['2026-03-01T00:00:00Z', '2026-06-01T00:00:00Z'];
    expect(weeklyScopeGrowth([...old, ...recent], '2025-12-01T00:00:00Z', 4, now)).toBeCloseTo(2 * SCOPE_GROWTH_DAMPING, 5);
  });

  it('never divides by less than a week, so a fresh race cannot spike', () => {
    const twoDaysIn = ['2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z'];
    expect(weeklyScopeGrowth(twoDaysIn, '2026-11-30T16:00:00Z', 12, now)).toBeCloseTo(2 * SCOPE_GROWTH_DAMPING, 5);
  });

  it('ignores future and malformed dates, and a bad race start gives no growth', () => {
    expect(weeklyScopeGrowth(['2027-01-01T00:00:00Z', 'nope'], '2026-11-01T00:00:00Z', 12, now)).toBe(0);
    expect(weeklyScopeGrowth(['2026-11-20T00:00:00Z'], 'not a date', 12, now)).toBe(0);
  });

  it('keeps the halving as a named, documented constant', () => {
    expect(SCOPE_GROWTH_DAMPING).toBe(0.5);
  });
});

describe('raceStartCutoff', () => {
  it('treats work filed on the race start day as the starting grid', () => {
    expect(raceStartCutoff('2026-11-09')).toBe(Date.parse('2026-11-10T00:00:00Z'));
    const backlog = Array.from({ length: 128 }, () => '2026-11-09T21:07:00Z');
    expect(weeklyScopeGrowth(backlog, '2026-11-09', 12, new Date('2026-12-02T16:00:00Z'))).toBe(0);
  });

  it('uses a full timestamp as-is, and NaN for junk', () => {
    expect(raceStartCutoff('2026-11-09T12:00:00Z')).toBe(Date.parse('2026-11-09T12:00:00Z'));
    expect(raceStartCutoff('soon')).toBeNaN();
  });
});

describe('weeklyThroughputSamples', () => {
  const now = new Date('2026-12-02T16:00:00Z');

  it('drops the live PIT partial week: first issue 9 Nov 21:07, oldest week ends 11 Nov 16:00 (1.8 days)', () => {
    const created = ['2026-11-09T21:07:00Z'];
    const resolved = ['2026-11-11T10:00:00Z', '2026-11-11T11:00:00Z', '2026-11-18T10:00:00Z', '2026-12-01T10:00:00Z'];
    expect(weeklyThroughputFrom(resolved, 4, now)).toEqual([2, 1, 0, 1]);
    expect(weeklyThroughputSamples(resolved, created, 12, now)).toEqual([1, 0, 1]);
  });

  it('scales a partial week with 3.5 days of data by 7/3.5', () => {
    const created = ['2026-11-08T04:00:00Z']; // oldest bucket ends 11 Nov 16:00 -> 3.5 days of data
    const resolved = ['2026-11-08T10:00:00Z', '2026-11-09T10:00:00Z'];
    const s = weeklyThroughputSamples(resolved, created, 12, now);
    expect(s).toHaveLength(4);
    expect(s[0]).toBeCloseTo(4, 5);
  });

  it('drops a week with under two days of data', () => {
    expect(MIN_DAYS_IN_PARTIAL_WEEK).toBe(2);
    const created = ['2026-11-10T10:00:00Z']; // 1.75 days into the oldest bucket (ends 11 Nov 16:00)
    expect(weeklyThroughputSamples(['2026-11-10T12:00:00Z'], created, 12, now)).toEqual([0, 0, 0]);
  });

  it('leaves full windows alone (project older than the window)', () => {
    const created = ['2025-01-01T00:00:00Z'];
    const resolved = ['2026-11-30T10:00:00Z'];
    expect(weeklyThroughputSamples(resolved, created, 2, now)).toEqual(weeklyThroughputFrom(resolved, 2, now));
  });

  it('is empty, not a fake zero week, for a project under two days old', () => {
    expect(weeklyThroughputSamples([], ['2026-12-01T20:00:00Z'], 12, now)).toEqual([]);
  });
});

describe('finish resolved to the day', () => {
  const run = () => monteCarloForecast({ weeklyThroughput: [8, 12, 10, 14, 9], remaining: 45 });

  it('puts every finish inside its week, and percentile days inside percentile weeks', () => {
    const f = run();
    for (const [day, count] of Object.entries(f.dayHistogram)) {
      expect(count).toBeGreaterThan(0);
      expect(Number(day)).toBeGreaterThan(0);
    }
    expect(Math.ceil(f.p50Days / 7)).toBe(f.p50Weeks);
    expect(Math.ceil(f.p85Days / 7)).toBe(f.p85Weeks);
  });

  it('gives an on-time chance that rises day by day, with values between the weekly steps', () => {
    const f = run();
    const chances = Array.from({ length: 50 }, (_, d) => toDatedForecast(f, '2026-12-16', addDays('2026-12-16', d)).onTimeProbability!);
    for (let i = 1; i < chances.length; i++) expect(chances[i]!).toBeGreaterThanOrEqual(chances[i - 1]!);
    expect(chances.some((c) => c > 0.3 && c < 0.7)).toBe(true);
  });
});
