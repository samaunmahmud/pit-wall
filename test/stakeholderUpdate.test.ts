import { describe, expect, it } from 'vitest';
import { buildMockRace } from '../src/domain/mockRace';
import {
  buildStakeholderUpdate,
  concernsFor,
  deliveryStatus,
  renderStakeholderUpdate,
} from '../src/domain/stakeholderUpdate';
import type { CarTelemetry, RaceState } from '../src/domain/types';

const NOW = new Date('2026-11-11T12:00:00Z');

function car(epicKey: string, extra: Partial<CarTelemetry> = {}): CarTelemetry {
  return {
    epicKey,
    name: `Epic ${epicKey}`,
    total: 10,
    done: 5,
    inProgress: 2,
    progress: 0.5,
    pace: 1,
    tyreWear: 10,
    engineTemp: 10,
    blockers: 0,
    oldestBlockerDays: 0,
    addedSinceStart: 0,
    state: 'green',
    ...extra,
  };
}

function race(cars: CarTelemetry[], onTime: number | undefined, notices: RaceState['notices'] = []): RaceState {
  return {
    projectKey: 'PIT',
    generatedAt: NOW.toISOString(),
    cars,
    forecast: {
      trials: 10000,
      p50Weeks: 4,
      p85Weeks: 6,
      p95Weeks: 7,
      p50Days: 28,
      p85Days: 42,
      p95Days: 49,
      histogram: {},
      dayHistogram: {},
      dnfRate: 0,
      startDate: '2026-11-11',
      p50Date: '2026-12-09',
      p85Date: '2026-12-23',
      p95Date: '2026-12-30',
      finishInSight: true,
      horizonWeeks: 104,
      meanWeeklyThroughput: 6,
      weeklyScopeGrowth: 1,
      targetDate: '2026-12-16',
      onTimeProbability: onTime,
    },
    qualifying: null,
    cutGains: [],
    radio: [],
    notices,
    source: 'mock',
  };
}

describe('deliveryStatus', () => {
  it('uses the same 80/50 bands as the rest of the app', () => {
    expect(deliveryStatus(0.8, true)).toBe('on_track');
    expect(deliveryStatus(0.795, true)).toBe('on_track'); // rounds to 80%
    expect(deliveryStatus(0.6, true)).toBe('at_risk');
    expect(deliveryStatus(0.49, true)).toBe('off_track');
    expect(deliveryStatus(0.9, false)).toBe('no_forecast');
    expect(deliveryStatus(undefined, true)).toBe('no_forecast');
  });
});

describe('concernsFor', () => {
  it('describes problems in plain words, with singular and plural', () => {
    const c = car('A', { blockers: 1, oldestBlockerDays: 6.4, addedSinceStart: 3, pace: 0.7, engineTemp: 60 });
    expect(concernsFor(c)).toEqual([
      '1 blocked item (oldest 6 days)',
      '3 items added since the start',
      'finishing work at 70% of the rate needed',
      'a lot of work in progress at once',
    ]);
  });
  it('leaves pace out without a reliable forecast', () => {
    expect(concernsFor(car('A', { pace: 0 }), false)).toEqual([]);
  });
});

describe('buildStakeholderUpdate', () => {
  it('reports an on-track release with no risks or decisions', () => {
    const u = buildStakeholderUpdate(race([car('A', { done: 10, total: 10 }), car('B')], 0.9));
    expect(u.status).toBe('on_track');
    expect(u.headline).toBe('90% chance of finishing by 16 Dec 2026.');
    expect(u.progress).toEqual({ done: 15, total: 20, epicsFinished: 1, epics: 2 });
    expect(u.risks).toEqual([]);
    expect(u.decisions).toEqual([]);
  });

  it('ranks the worst epics first, caps them and asks for scope and date decisions', () => {
    const cars = [
      car('A', { state: 'amber', pace: 0.8 }),
      car('B', { state: 'red', blockers: 3, oldestBlockerDays: 9, tyreWear: 80, pace: 0.5 }),
      car('C', { state: 'red', addedSinceStart: 6, tyreWear: 70, pace: 0.6 }),
      car('D', { state: 'amber', engineTemp: 60 }),
      car('E'),
    ];
    const u = buildStakeholderUpdate(race(cars, 0.3));
    expect(u.status).toBe('off_track');
    expect(u.risks.map((r) => r.epic)).toEqual(['B Epic B', 'C Epic C', 'D Epic D']);
    expect(u.risks[0]!.severity).toBe('high');
    expect(u.decisions).toEqual([
      'Review scope on B Epic B, C Epic C: cutting or deferring them is the quickest way to recover the date.',
      'Agree whether 16 Dec 2026 still holds or should move towards 23 Dec 2026.',
      'Help clear the oldest blocked items.',
    ]);
  });

  it('gives no dates without history and keeps warnings as notes', () => {
    const u = buildStakeholderUpdate(
      race([car('A', { state: 'amber', pace: 0 })], 0, [
        { code: 'no_history', severity: 'warning', title: 'No lap times yet', detail: 'x' },
        { code: 'unlinked_work', severity: 'warning', title: 'Unlinked work', detail: '4 items have no epic.' },
      ]),
    );
    expect(u.status).toBe('no_forecast');
    expect(u.forecast).toEqual([]);
    expect(u.headline).toMatch(/^Not enough completed work yet/);
    expect(u.risks[0]!.concerns).toEqual(['trending the wrong way']);
    expect(u.caveats).toEqual(['Unlinked work: 4 items have no epic.']);
  });
});

describe('renderStakeholderUpdate', () => {
  it('renders the mock race as plain text with no people and no racing jargon', () => {
    const text = renderStakeholderUpdate(buildStakeholderUpdate(buildMockRace(NOW)));
    expect(text).toMatch(/^PIT delivery update, 11 Nov 2026\n\nStatus: /);
    expect(text).toContain('Decisions needed');
    expect(text).not.toMatch(/box|tyre|lights out|engine|lap/i);
    expect(text).not.toMatch(/assignee|accountId/i);
  });
});
