import { describe, expect, it } from 'vitest';
import {
  atNine,
  batches,
  dailyThroughput,
  futureSprintSize,
  orderForStart,
  planRollover,
  planSprintScope,
  planSprintSetup,
  sprintNumber,
  workdaysBetween,
} from '../scripts/seed/sprintPlan.mjs';

const NOW = new Date('2026-11-18T14:30:00.000Z'); // a Wednesday
const day = (iso) => iso.slice(0, 10);

describe('helpers', () => {
  it('sprint numbers, including Jira\'s default sprint name', () => {
    expect(sprintNumber('PIT Sprint 4')).toBe(4);
    expect(sprintNumber('SCRUM Sprint 1')).toBe(1);
    expect(sprintNumber('Hardening')).toBeNull();
  });

  it('workdays skip weekends, exclusive of the start day', () => {
    expect(workdaysBetween(NOW, new Date('2026-11-25T09:00:00Z'))).toBe(5); // Thu..Wed
    expect(workdaysBetween(NOW, NOW)).toBe(0);
  });

  it('pace has a floor for a brand new project', () => {
    expect(dailyThroughput(15)).toBe(1.5);
    expect(dailyThroughput(0)).toBe(1.5);
    expect(dailyThroughput(30)).toBe(3);
  });

  it('batches of 50 for the move API', () => {
    const keys = Array.from({ length: 120 }, (_, i) => `PIT-${i + 1}`);
    expect(batches(keys).map((b) => b.length)).toEqual([50, 50, 20]);
  });
});

describe('planSprintSetup', () => {
  it('fresh board with Jira\'s empty default sprint: reuse it as the active sprint, add two planned ones', () => {
    const { steps, warnings } = planSprintSetup([{ id: 1, name: 'SCRUM Sprint 1', state: 'future' }], 'PIT', NOW);
    expect(warnings).toEqual([]);
    expect(steps).toHaveLength(3);
    const [start, f1, f2] = steps;
    expect(start).toMatchObject({ type: 'start', id: 1, name: 'PIT Sprint 1' });
    expect(day(start.startDate)).toBe('2026-11-11'); // a week ago
    expect(day(start.endDate)).toBe('2026-11-25'); // ends in a week
    expect(f1).toMatchObject({ type: 'create', name: 'PIT Sprint 2', startDate: start.endDate });
    expect(f2).toMatchObject({ type: 'create', name: 'PIT Sprint 3', startDate: f1.endDate });
    expect(day(f2.endDate)).toBe('2026-12-23');
  });

  it('empty board: creates and starts one, then two future sprints', () => {
    const { steps } = planSprintSetup([], 'PIT', NOW);
    expect(steps.map((s) => [s.type, s.name, !!s.start])).toEqual([
      ['create', 'PIT Sprint 1', true],
      ['create', 'PIT Sprint 2', false],
      ['create', 'PIT Sprint 3', false],
    ]);
  });

  it('idempotent: the demo shape plans nothing', () => {
    const active = { id: 1, name: 'PIT Sprint 1', state: 'active', startDate: '2026-11-11T09:00:00.000Z', endDate: '2026-11-25T09:00:00.000Z' };
    const f1 = { id: 2, name: 'PIT Sprint 2', state: 'future', startDate: '2026-11-25T09:00:00.000Z', endDate: '2026-12-09T09:00:00.000Z' };
    const f2 = { id: 3, name: 'PIT Sprint 3', state: 'future', startDate: '2026-12-09T09:00:00.000Z', endDate: '2026-12-23T09:00:00.000Z' };
    expect(planSprintSetup([active, f1, f2], 'PIT', NOW)).toEqual({ steps: [], warnings: [] });
    // Applying a fresh plan and planning again also converges (no duplicates).
    const closed = { id: 0, name: 'PIT Sprint 0', state: 'closed' };
    expect(planSprintSetup([closed, active, f1, f2], 'PIT', NOW).steps).toEqual([]);
  });

  it('numbering continues after closed sprints; undated future sprints get planned dates', () => {
    const sprints = [
      { id: 1, name: 'PIT Sprint 1', state: 'closed' },
      { id: 2, name: 'PIT Sprint 2', state: 'active', startDate: '2026-11-11T09:00:00.000Z', endDate: '2026-11-25T09:00:00.000Z' },
      { id: 3, name: 'PIT Sprint 3', state: 'future' },
    ];
    const { steps } = planSprintSetup(sprints, 'PIT', NOW);
    expect(steps[0]).toMatchObject({ type: 'update', id: 3, startDate: '2026-11-25T09:00:00.000Z' });
    expect(steps[1]).toMatchObject({ type: 'create', name: 'PIT Sprint 4', startDate: steps[0].endDate });
  });

  it('refuses shapes it should not touch', () => {
    const two = [
      { id: 1, name: 'A', state: 'active', endDate: '2026-11-25T09:00:00.000Z' },
      { id: 2, name: 'B', state: 'active', endDate: '2026-11-25T09:00:00.000Z' },
    ];
    expect(planSprintSetup(two, 'PIT', NOW)).toMatchObject({ steps: [] });
    expect(planSprintSetup(two, 'PIT', NOW).warnings[0]).toMatch(/2 active/);
    const noEnd = [{ id: 1, name: 'A', state: 'active' }];
    expect(planSprintSetup(noEnd, 'PIT', NOW).warnings[0]).toMatch(/no end date/);
  });
});

describe('planRollover', () => {
  const active = { id: 1, name: 'PIT Sprint 1', state: 'active', startDate: '2026-11-11T09:00:00.000Z', endDate: '2026-11-25T09:00:00.000Z' };
  const next = { id: 2, name: 'PIT Sprint 2', state: 'future', startDate: '2026-11-25T09:00:00.000Z', endDate: '2026-12-09T09:00:00.000Z' };

  it('nothing to do before the end date', () => {
    expect(planRollover([active, next], NOW)).toBeNull();
  });

  it('on the end date: close, start the next now, keep its planned end', () => {
    const at = new Date('2026-11-25T09:17:00.000Z');
    expect(planRollover([active, next], at)).toEqual({
      closeId: 1,
      closeName: 'PIT Sprint 1',
      startId: 2,
      startName: 'PIT Sprint 2',
      startDate: at.toISOString(),
      endDate: '2026-12-09T09:00:00.000Z',
    });
  });

  it('a late rollover (missed ticks) still gives the next sprint at least a week', () => {
    const late = new Date('2026-12-05T09:17:00.000Z');
    const plan = planRollover([active, next], late);
    expect(day(plan.endDate)).toBe('2026-12-19');
  });

  it('no future sprint: the executor creates one', () => {
    expect(planRollover([active], new Date('2026-11-26T09:00:00Z'))).toMatchObject({ startId: null });
  });
});

describe('planSprintScope', () => {
  const keys = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`);

  it('active sprint: done + in progress + to-do just above pace; futures get the next items', () => {
    const scope = planSprintScope({
      doneThisSprint: keys('D', 6),
      inProgress: keys('P', 8),
      todo: keys('T', 60),
      throughput: 2,
      workdaysLeft: 5,
    });
    // ceil(2 * 5 * 1.15) = 12 remaining committed: 8 in progress + 4 to-do.
    expect(scope.active).toEqual([...keys('D', 6), ...keys('P', 8), 'T-1', 'T-2', 'T-3', 'T-4']);
    expect(scope.future[0]).toHaveLength(futureSprintSize(2, 0)); // 20
    expect(scope.future[0][0]).toBe('T-5');
    expect(scope.future[1]).toHaveLength(futureSprintSize(2, 1)); // 10
    expect(scope.backlog).toHaveLength(60 - 4 - 20 - 10);
  });

  it('never drops in-progress work; still adds a few to-do items when already over pace (PIT live: 12 in progress, pace 1.5)', () => {
    const scope = planSprintScope({ doneThisSprint: keys('D', 13), inProgress: keys('P', 12), todo: keys('T', 84), throughput: 1.5, workdaysLeft: 5 });
    expect(scope.active).toEqual([...keys('D', 13), ...keys('P', 12), 'T-1', 'T-2', 'T-3']);
    expect(scope.future[0][0]).toBe('T-4');
  });

  it('copes with an almost empty backlog', () => {
    const scope = planSprintScope({ doneThisSprint: [], inProgress: [], todo: ['T-1'], throughput: 2, workdaysLeft: 5 });
    expect(scope).toEqual({ active: ['T-1'], future: [[], []], backlog: [] });
  });
});

describe('orderForStart', () => {
  it('sprint work first, then the rest, each in priority order', () => {
    expect(orderForStart(['A', 'B', 'C', 'D'], ['C', 'A'])).toEqual(['A', 'C', 'B', 'D']);
  });
});

describe('atNine', () => {
  it('pins the time to 09:00 UTC', () => {
    expect(atNine(NOW).toISOString()).toBe('2026-11-18T09:00:00.000Z');
  });
});
