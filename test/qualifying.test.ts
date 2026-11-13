import { describe, expect, it } from 'vitest';
import { buildQualifying, describeQualifying, pickCommitment, qualify } from '../src/domain/qualifying';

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

describe('pickCommitment', () => {
  const NOW = new Date('2026-11-13T12:00:00Z');
  const sprint = { name: 'PIT Sprint 7', endDate: '2026-11-19T17:00:00.000Z', total: 20, done: 6 };
  const setup = { items: 12, days: 14 };

  it('prefers the active sprint: what is left of it, in the days left', () => {
    expect(pickCommitment(sprint, setup, NOW)).toEqual({
      source: 'sprint',
      label: 'PIT Sprint 7',
      remaining: 14,
      days: 7, // 6 days 5 hours, rounded up: today counts
      endDate: '2026-11-19',
      sprintTotal: 20,
      sprintDone: 6,
    });
  });

  it('falls back to the race setup number when there is no sprint', () => {
    expect(pickCommitment(null, setup, NOW)).toEqual({
      source: 'setup',
      label: 'Next 14 days',
      remaining: 12,
      days: 14,
      endDate: '2026-11-27',
    });
  });

  it('falls back when the sprint end date is unreadable', () => {
    expect(pickCommitment({ ...sprint, endDate: 'soon' }, setup, NOW)?.source).toBe('setup');
  });

  it('is null with no sprint and no setup number', () => {
    expect(pickCommitment(null, { items: null, days: 14 }, NOW)).toBeNull();
  });

  it('treats an overdue sprint as zero days left and clamps bad counts', () => {
    const c = pickCommitment({ ...sprint, endDate: '2026-11-10T00:00:00Z', done: 25 }, setup, NOW)!;
    expect(c).toMatchObject({ days: 0, remaining: 0, sprintDone: 20 });
  });
});

describe('buildQualifying', () => {
  const NOW = new Date('2026-11-13T12:00:00Z');

  it('runs the commitment through the simulation and summarises it', () => {
    const c = pickCommitment({ name: 'Sprint 7', endDate: '2026-11-27T12:00:00Z', total: 20, done: 6 }, { items: null, days: 14 }, NOW);
    const v = buildQualifying(c, [5, 5, 5])!;
    expect(v).toMatchObject({ source: 'sprint', committed: 14, days: 14, verdict: 'overcommitted', confidentItems: 10, sprintTotal: 20 });
    expect(v.summary).toBe('Sprint 7: Over-committed by 4. Only 0% chance of 14 items in 14 days; commit to 10.');
  });

  it('says so when the sprint is already finished', () => {
    const c = pickCommitment({ name: 'Sprint 7', endDate: '2026-11-20T12:00:00Z', total: 8, done: 8 }, { items: null, days: 14 }, NOW);
    expect(buildQualifying(c, [5])!).toMatchObject({ verdict: 'safe', summary: 'Sprint 7: everything committed is done.' });
  });

  it('says so when time has run out with work still open', () => {
    const c = pickCommitment({ name: 'Sprint 7', endDate: '2026-11-12T12:00:00Z', total: 8, done: 5 }, { items: null, days: 14 }, NOW);
    expect(buildQualifying(c, [5])!).toMatchObject({
      verdict: 'overcommitted',
      summary: 'Sprint 7: window has closed with 3 items still open.',
    });
  });

  it('does not name a setup window in the summary', () => {
    const v = buildQualifying(pickCommitment(null, { items: 10, days: 14 }, NOW), [5, 5])!;
    expect(v.summary).toBe('Qualifying safe. 100% chance of finishing 10 items in 14 days.');
  });

  it('is null when nothing is committed', () => {
    expect(buildQualifying(null, [5])).toBeNull();
  });
});

describe('describeQualifying with patchy history', () => {
  it('never tells a team to commit to zero', () => {
    const r = qualify({ committed: 6, weeklyThroughput: [0, 0, 0, 0, 0, 10], days: 7, seed: 3 });
    expect(r.confidentItems).toBe(0);
    expect(describeQualifying(r)).not.toMatch(/commit to 0|0 is the safe number/);
    expect(describeQualifying(r)).toContain('too uneven to name a safe number');
  });
});
