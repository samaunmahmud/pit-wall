import { describe, expect, it } from 'vitest';
import { buildDemoData, buildDemoRace, demoSnapshots, demoStrategyContext, isDemoIssueKey } from '../src/domain/demoRace';
import { findStrategy, struggling } from '../src/domain/optimiser';
import { hasReliableForecast } from '../src/domain/readiness';
import { simulateStrategy } from '../src/domain/strategy';

// Different weekdays and times, so the story can't depend on when a judge opens it.
const DAYS = ['2026-12-16T10:00:00Z', '2026-12-19T23:30:00Z', '2026-12-21T06:00:00Z', '2027-03-02T12:00:00Z'].map((d) => new Date(d));

describe('demo race', () => {
  it.each(DAYS)('tells the same story on %s: a coin-flip release, one red epic, a cut that saves it', (now) => {
    const race = buildDemoRace('ABC', now);
    expect(race.source).toBe('demo');
    expect(race.projectKey).toBe('ABC');
    expect(hasReliableForecast(race.notices)).toBe(true);
    const onTime = race.forecast.onTimeProbability!;
    expect(onTime).toBeGreaterThanOrEqual(0.3);
    expect(onTime).toBeLessThanOrEqual(0.6);
    const red = race.cars.filter((c) => c.state === 'red');
    expect(red.map((c) => c.name)).toEqual(['Checkout redesign']);
    expect(race.cars.filter((c) => c.state === 'green').length).toBeGreaterThanOrEqual(2);
    expect(race.cutGains[0]).toMatchObject({ epicKey: 'DEMO-1' });
    const saved = simulateStrategy(demoStrategyContext('ABC', now), { cutEpics: ['DEMO-1'] });
    expect(saved.scenario.onTimeProbability!).toBeGreaterThanOrEqual(0.85);
    expect(race.radio.some((r) => r.priority === 'box' && r.epicKey === 'DEMO-1')).toBe(true);
  });

  it('is deterministic', () => {
    const now = DAYS[0]!;
    expect(buildDemoRace('ABC', now)).toEqual(buildDemoRace('ABC', now));
  });

  it('only uses DEMO keys, and every resolved date is after its created date and not in the future', () => {
    const now = DAYS[0]!;
    const { epics, items } = buildDemoData(now);
    for (const k of [...epics.map((e) => e.key), ...items.map((i) => i.key)]) expect(isDemoIssueKey(k)).toBe(true);
    for (const i of items) {
      if (!i.resolved) continue;
      expect(Date.parse(i.resolved)).toBeGreaterThan(Date.parse(i.created));
      expect(Date.parse(i.resolved)).toBeLessThanOrEqual(now.getTime());
    }
  });

  it('has two weeks of history for replay, with the cars moving', () => {
    const snaps = demoSnapshots('ABC', DAYS[0]!);
    expect(snaps.length).toBe(13);
    const total = (i: number) => snaps[i]!.cars.reduce((s, c) => s + c.done, 0);
    expect(total(snaps.length - 1)).toBeGreaterThan(total(0));
  });

  it('the optimiser finds the cut that saves the date', () => {
    const r = findStrategy(demoStrategyContext('ABC', DAYS[0]!), struggling(buildDemoRace('ABC', DAYS[0]!).cars));
    expect(r.verdict).toBe('found');
    expect(r.best!.onTime).toBeGreaterThanOrEqual(0.85);
    // The story: the cheapest call is boxing the troubled epic, not a healthy one or a staffing ask.
    expect(r.best!.scenario).toEqual({ cutEpics: ['DEMO-1'] });
  });

  it('runs on a noon clock, so the numbers never change during the day', () => {
    const early = buildDemoRace('ABC', new Date('2026-12-16T00:05:00Z'));
    const late = buildDemoRace('ABC', new Date('2026-12-16T23:55:00Z'));
    expect(late.forecast).toEqual(early.forecast);
    expect(late.cars).toEqual(early.cars);
  });

  it('recognises demo issue keys only', () => {
    expect(isDemoIssueKey(' demo-12 ')).toBe(true);
    expect(isDemoIssueKey('PIT-12')).toBe(false);
    expect(isDemoIssueKey('DEMOX-1')).toBe(false);
    expect(isDemoIssueKey(undefined)).toBe(false);
  });
});
