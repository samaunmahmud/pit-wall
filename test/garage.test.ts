import { describe, expect, it } from 'vitest';
import { buildGarage, garageLinks } from '../src/domain/garage';
import { computeCarTelemetry } from '../src/domain/telemetry';
import type { CarTelemetry, WorkItem } from '../src/domain/types';

const car = (over: Partial<CarTelemetry> = {}): CarTelemetry => ({
  epicKey: 'PIT-4',
  name: 'Fraud signals',
  total: 30,
  done: 10,
  inProgress: 6,
  progress: 1 / 3,
  pace: 0.66,
  tyreWear: 98,
  engineTemp: 24,
  blockers: 4,
  oldestBlockerDays: 6.1,
  addedSinceStart: 6,
  reopens: 1,
  state: 'red',
  ...over,
});

describe('buildGarage', () => {
  it('names the signals behind a red car, worst first', () => {
    const g = buildGarage(car());
    expect(g.factors[0]!.level).toBe('red');
    expect(g.factors.filter((f) => f.level === 'red').map((f) => f.key)).toEqual(['tyre', 'blockers']);
    expect(g.summary).toBe('Box, driven by tyre wear and blocked.');
  });

  it('counts open blockers from other teams so the Blocked signal agrees with the context line', () => {
    const clear = buildGarage(car({ blockers: 0, oldestBlockerDays: 0 }), undefined, undefined, ['OPS-1']);
    const b = clear.factors.find((f) => f.key === 'blockers')!;
    expect([b.level, b.value, b.detail]).toEqual(['amber', '1', 'No blocked items inside this epic; 1 blocker from another team (OPS-1).']);
    const both = buildGarage(car(), undefined, undefined, ['OPS-1', 'WEB-2']).factors.find((f) => f.key === 'blockers')!;
    expect([both.value, both.detail]).toEqual(['6', 'Oldest has waited 6.1 days. Plus 2 blockers from another team (OPS-1, WEB-2).']);
    expect(buildGarage(car({ blockers: 0, oldestBlockerDays: 0 })).factors.find((f) => f.key === 'blockers')!.detail).toBe('Nothing blocked.');
  });

  it('splits tyre wear by cause, largest first, matching the gauge formula', () => {
    const g = buildGarage(car());
    // 4 blockers × 12 + 6.1 days × 3 = 66.3; 6/30 × 60 = 12; 1 reopen × 6.
    expect(g.tyre).toEqual([
      { key: 'blockers', label: 'Blockers and their age', points: 66 },
      { key: 'scope', label: 'Scope added mid-race', points: 12 },
      { key: 'reopens', label: 'Reopened items', points: 6 },
    ]);
  });

  it('agrees with computeCarTelemetry on the tyre wear total', () => {
    const now = new Date('2026-11-20T00:00:00Z');
    const item = (key: string, over: Partial<WorkItem> = {}): WorkItem => ({
      key, summary: key, epicKey: 'PIT-1', statusCategory: 'todo', statusName: 'To Do',
      created: '2026-11-01T00:00:00Z', resolved: null, blockedSince: null, reopenCount: 0, assigneeId: null, ...over,
    });
    const items = [
      item('A-1', { blockedSince: '2026-11-17T00:00:00Z' }),
      item('A-2', { reopenCount: 2 }),
      item('A-3', { created: '2026-11-15T00:00:00Z' }),
      item('A-4', { statusCategory: 'done', resolved: '2026-11-10T00:00:00Z' }),
    ];
    const [c] = computeCarTelemetry([{ key: 'PIT-1', summary: 'x' }], items, { raceStart: '2026-11-10', targetDate: '2026-12-10', now });
    const sum = buildGarage(c!).tyre.reduce((s, p) => s + p.points, 0);
    expect(Math.abs(sum - c!.tyreWear)).toBeLessThanOrEqual(1);
    expect(c!.reopens).toBe(2);
  });

  it('suggests clearing blockers first and quotes the cut gain', () => {
    const g = buildGarage(car(), { epicKey: 'PIT-4', openItems: 20, daysGainedP85: 7 });
    expect(g.actions[0]).toBe('Clear the oldest blocker first: it has waited 6.1 days.');
    expect(g.actions.length).toBeLessThanOrEqual(3);
  });

  it('says when a cut would not move the date', () => {
    const g = buildGarage(car({ blockers: 0, oldestBlockerDays: 0, addedSinceStart: 0, reopens: 0 }), { epicKey: 'PIT-4', openItems: 2, daysGainedP85: 0 });
    expect(g.actions).toEqual(['Cutting it alone doesn’t move the P85 finish; blockers and scope are the better levers.']);
  });

  it('never shows a factor worse than its car', () => {
    const g = buildGarage(car({ state: 'amber', pace: 0.5 }));
    expect(g.factors.some((f) => f.level === 'red')).toBe(false);
    expect(g.summary.startsWith('Watch, driven by')).toBe(true);
  });

  it('has a calm read for a green car', () => {
    const g = buildGarage(car({ state: 'green', pace: 1.2, tyreWear: 0, blockers: 0, oldestBlockerDays: 0, addedSinceStart: 0, reopens: 0, engineTemp: 10 }));
    expect(g.summary).toBe('On track: every signal inside its limits.');
    expect(g.tyre).toEqual([]);
    expect(g.actions).toEqual(['Nothing to do. Leave it in clean air.']);
  });

  it('handles cars from snapshots saved before reopens existed', () => {
    const { reopens: _, ...old } = car();
    expect(buildGarage(old as CarTelemetry).factors.find((f) => f.key === 'reopens')!.value).toBe('0');
  });
});

describe('garageLinks', () => {
  it('builds site-relative links for a plain issue key', () => {
    const l = garageLinks('PIT-4')!;
    expect(l.epic).toBe('/browse/PIT-4');
    expect(decodeURIComponent(l.openWork)).toBe('/issues/?jql=parent = PIT-4 AND statusCategory != Done ORDER BY status DESC, created ASC');
  });
  it('refuses anything that could inject JQL', () => {
    expect(garageLinks('PIT-4 OR project = X')).toBeNull();
    expect(garageLinks('pit-4')).toBeNull();
  });
});

describe('the plan line', () => {
  it('counts items ahead of or behind an on-plan epic of the same size', async () => {
    const { itemsVsPlan } = await import('../src/domain/garage');
    // 30 items, half the race gone: on plan would be 15 done.
    expect(itemsVsPlan(car({ done: 10 }), 0.5)).toBe(-5);
    expect(itemsVsPlan(car({ done: 18 }), 0.5)).toBe(3);
    expect(itemsVsPlan(car({ total: 0, done: 0 }), 0.5)).toBeNull();
    expect(itemsVsPlan(car(), undefined)).toBeNull();
  });
  it('says it in the pace detail', () => {
    const pace = buildGarage(car({ done: 10, progress: 1 / 3 }), undefined, 0.5).factors.find((f) => f.key === 'pace')!;
    expect(pace.detail).toBe('33% done with 50% of the race gone. 5 items behind the plan line.');
  });
});
