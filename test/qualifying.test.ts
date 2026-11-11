import { describe, expect, it } from 'vitest';
import { describeQualifying, qualify } from '../src/domain/qualifying';

describe('qualify', () => {
  it('is certain when steady throughput covers the commitment exactly', () => {
    const r = qualify({ committed: 10, weeklyThroughput: [5, 5, 5], days: 14 });
    expect(r).toMatchObject({ probability: 1, likelyItems: 10, confidentItems: 10, overBy: 0, verdict: 'safe' });
  });

  it('flags a commitment steady throughput can never reach', () => {
    const r = qualify({ committed: 12, weeklyThroughput: [5, 5, 5], days: 14 });
    expect(r).toMatchObject({ probability: 0, confidentItems: 10, overBy: 2, verdict: 'overcommitted' });
  });

  it('scales a partial last week without biasing the average', () => {
    // 10 days = 1 week + 3/7 of a week: 5 + 15/7 ≈ 7.14 items on average.
    const r = qualify({ committed: 7, weeklyThroughput: [5], days: 10, trials: 20_000 });
    expect(r.likelyItems).toBe(7);
    expect(r.probability).toBeGreaterThan(0.99); // 7 or 8, never fewer
    expect(qualify({ committed: 8, weeklyThroughput: [5], days: 10, trials: 20_000 }).probability).toBeCloseTo(1 / 7, 1);
  });

  it('calls a coin-flip commitment tight and names the safe number', () => {
    const r = qualify({ committed: 12, weeklyThroughput: [2, 4, 6, 8, 10], days: 14, seed: 7 });
    expect(r.verdict === 'tight' || r.verdict === 'overcommitted').toBe(true);
    expect(r.confidentItems).toBeLessThan(12);
    expect(r.overBy).toBe(12 - r.confidentItems);
  });

  it('applies the capacity factor', () => {
    const r = qualify({ committed: 8, weeklyThroughput: [5], days: 14, capacityFactor: 0.8 });
    expect(r).toMatchObject({ likelyItems: 8, probability: 1 });
  });

  it('reports no history instead of a fake 0% verdict', () => {
    for (const weeklyThroughput of [[], [0, 0, 0], [Number.NaN, -1]]) {
      expect(qualify({ committed: 5, weeklyThroughput, days: 14 }).verdict).toBe('no_history');
    }
    expect(qualify({ committed: 5, weeklyThroughput: [5], days: 14, capacityFactor: 0 }).verdict).toBe('no_history');
  });

  it('treats an empty commitment as safe', () => {
    expect(qualify({ committed: 0, weeklyThroughput: [3], days: 14 }).verdict).toBe('safe');
  });

  it('is reproducible for the same seed', () => {
    const input = { committed: 15, weeklyThroughput: [3, 9, 6, 12, 4], days: 14, seed: 3 };
    expect(qualify(input)).toEqual(qualify(input));
  });
});

describe('describeQualifying', () => {
  it('names the safe number when over-committed', () => {
    const text = describeQualifying(qualify({ committed: 12, weeklyThroughput: [5], days: 14 }));
    expect(text).toBe('Over-committed by 2. Only 0% chance of 12 items in 14 days; commit to 10.');
  });
  it('says so plainly with no history', () => {
    expect(describeQualifying(qualify({ committed: 4, weeklyThroughput: [], days: 1 }))).toBe(
      "No completed work yet, so 4 items in 1 day can't be checked.",
    );
  });
});
