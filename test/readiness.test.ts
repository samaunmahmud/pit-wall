import { describe, expect, it } from 'vitest';
import { failureCodeFromStatus, FAILURE_COPY, isFailureCode } from '../src/domain/failure';
import { buildMockRace, MOCK_DATA_SCENARIOS } from '../src/domain/mockRace';
import { generateRadioCalls } from '../src/domain/radio';
import { assessRace, hasReliableForecast, isBlocked } from '../src/domain/readiness';
import type { DatedForecast, Epic, WorkItem } from '../src/domain/types';

const now = new Date('2026-11-08T12:00:00Z');
const epics: Epic[] = [{ key: 'PIT-1', summary: 'Payments' }];

function item(overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    key: 'PIT-10',
    summary: 'x',
    epicKey: 'PIT-1',
    statusCategory: 'todo',
    statusName: 'To Do',
    created: '2026-10-01T00:00:00Z',
    resolved: null,
    blockedSince: null,
    reopenCount: 0,
    assigneeId: null,
    ...overrides,
  };
}

const codes = (n: ReturnType<typeof assessRace>) => n.map((x) => x.code);

describe('assessRace', () => {
  it('blocks when the project has no epics', () => {
    const n = assessRace({ epics: [], items: [item()], throughput: [1, 2, 3] });
    expect(codes(n)).toEqual(['no_epics']);
    expect(isBlocked(n)).toBe(true);
    expect(hasReliableForecast(n)).toBe(false);
  });

  it('blocks when epics exist but nothing is linked to them', () => {
    const n = assessRace({ epics, items: [item({ epicKey: null })], throughput: [1, 1, 1] });
    expect(codes(n)).toEqual(['no_work']);
    expect(n[0]!.detail).toContain('1 epic found');
  });

  it('flags no history when nothing completed in the window', () => {
    const n = assessRace({ epics, items: [item()], throughput: [0, 0, 0, 0] });
    expect(codes(n)).toEqual(['no_history']);
    expect(isBlocked(n)).toBe(false);
    expect(hasReliableForecast(n)).toBe(false);
  });

  it('flags thin history but still trusts the forecast', () => {
    const n = assessRace({ epics, items: [item()], throughput: [0, 0, 0, 2, 3] });
    expect(codes(n)).toEqual(['thin_history']);
    expect(hasReliableForecast(n)).toBe(true);
  });

  it('words a young project as short history, not as idle weeks', () => {
    const young = assessRace({ epics, items: [item()], throughput: [4] });
    expect(codes(young)).toEqual(['thin_history']);
    expect(young[0]!.detail).toMatch(/^This project only has 1 week of history so far\./);
    const patchy = assessRace({ epics, items: [item()], throughput: [0, 0, 0, 2, 3] });
    expect(patchy[0]!.detail).toMatch(/^Only 2 of the last 5 weeks had completed work\./);
    expect(assessRace({ epics, items: [item()], throughput: [0] })[0]!.detail).toContain('in the last 1 week,');
  });

  it('is quiet with healthy history', () => {
    expect(assessRace({ epics, items: [item()], throughput: [2, 3, 1, 4] })).toEqual([]);
  });

  it('waves the chequered flag when everything is done, regardless of history', () => {
    const n = assessRace({ epics, items: [item({ statusCategory: 'done' })], throughput: [0, 0, 0] });
    expect(codes(n)).toEqual(['chequered_flag']);
    expect(hasReliableForecast(n)).toBe(true);
  });

  it('notes work outside any epic without blocking', () => {
    const n = assessRace({ epics, items: [item(), item({ key: 'PIT-11', epicKey: null })], throughput: [2, 2, 2] });
    expect(codes(n)).toEqual(['unlinked_work']);
    expect(n[0]!.detail).toMatch(/^1 work item sits outside/);
  });
});

describe('radio with an unreliable forecast', () => {
  const forecast = {
    trials: 100, p50Weeks: 105, p85Weeks: 105, p95Weeks: 105, p50Days: 729, p85Days: 729, p95Days: 729, histogram: {}, dayHistogram: {}, dnfRate: 1,
    startDate: '2026-11-08', p50Date: null, p85Date: null, p95Date: null,
    finishInSight: false, horizonWeeks: 104, meanWeeklyThroughput: 0, weeklyScopeGrowth: 0,
    targetDate: '2026-12-20', onTimeProbability: 0,
  } satisfies DatedForecast;

  it('does not call box box over a 0% that only means "no data"', () => {
    expect(generateRadioCalls([], forecast, now)[0]!.priority).toBe('box');
    expect(generateRadioCalls([], forecast, now, { forecastReliable: false })).toEqual([]);
  });
});

describe('failures', () => {
  it('maps HTTP statuses to codes', () => {
    expect(failureCodeFromStatus(401)).toBe('permission_denied');
    expect(failureCodeFromStatus(403)).toBe('permission_denied');
    expect(failureCodeFromStatus(404)).toBe('not_found');
    expect(failureCodeFromStatus(429)).toBe('rate_limited');
    expect(failureCodeFromStatus(503)).toBe('jira_unavailable');
    expect(failureCodeFromStatus(418)).toBe('unknown');
  });

  it('has copy for every code and recognises only real codes', () => {
    for (const code of Object.keys(FAILURE_COPY)) expect(isFailureCode(code)).toBe(true);
    expect(isFailureCode('nope')).toBe(false);
    expect(isFailureCode(undefined)).toBe(false);
  });
});

describe('mock scenarios', () => {
  const expected: Record<(typeof MOCK_DATA_SCENARIOS)[number], string[]> = {
    normal: [],
    no_epics: ['no_epics'],
    no_work: ['no_work'],
    no_history: ['no_history'],
    thin_history: ['thin_history'],
    finished: ['chequered_flag'],
    clustered: [],
    no_sprint: [],
    no_finish: [],
    big_project: ['partial_data'],
  };

  for (const scenario of MOCK_DATA_SCENARIOS) {
    it(`${scenario} produces the matching notices`, () => {
      expect(codes(buildMockRace(now, undefined, scenario).notices)).toEqual(expected[scenario]);
    });
  }
});

describe('assessRace on a project too big to load whole', () => {
  it('warns that only the newest items were read, without blocking the forecast', () => {
    const n = assessRace({ epics, items: [item()], throughput: [2, 3, 1, 4], truncated: true });
    expect(codes(n)).toEqual(['partial_data']);
    expect(n[0]!.severity).toBe('warning');
    expect(n[0]!.detail).toContain('newest 1');
    expect(hasReliableForecast(n)).toBe(true);
  });

  it('says nothing when the load was whole', () => {
    expect(assessRace({ epics, items: [item()], throughput: [2, 3, 1, 4], truncated: false })).toEqual([]);
  });
});
