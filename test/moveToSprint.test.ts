import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pickNextSprint, planMoveToNextSprint, type FutureSprint } from '../src/domain/jiraChanges';
import { toFutureSprints, toSprintBoardIds } from '../src/jira/sprint';

const sprint = (id: number, name: string, startDate: string | null = null): FutureSprint => ({ id, name, startDate });

describe('pickNextSprint', () => {
  it('earliest planned start wins', () => {
    const next = pickNextSprint([sprint(9, 'S9', '2026-12-14'), sprint(7, 'S7', '2026-12-01'), sprint(8, 'S8')]);
    expect(next?.id).toBe(7);
  });

  it('without start dates, keeps the board order', () => {
    expect(pickNextSprint([sprint(12, 'Later'), sprint(4, 'Sooner')])?.id).toBe(12);
  });

  it('dated sprints come before undated ones; bad dates count as undated', () => {
    expect(pickNextSprint([sprint(1, 'A', 'not a date'), sprint(2, 'B', '2027-01-05')])?.id).toBe(2);
  });

  it('none to pick', () => {
    expect(pickNextSprint([])).toBeNull();
  });
});

describe('planMoveToNextSprint', () => {
  it('names the sprint and ties the code to it', () => {
    const a = planMoveToNextSprint('pit-4', sprint(31, 'PIT Sprint 3'));
    const b = planMoveToNextSprint('PIT-4', sprint(32, 'PIT Sprint 4'));
    expect(a.ok && a.change).toMatchObject({ kind: 'move_to_sprint', issueKey: 'PIT-4', sprintId: 31, sprintName: 'PIT Sprint 3' });
    expect(a.ok && a.change.summary).toContain('"PIT Sprint 3"');
    expect(a.ok && b.ok && a.change.confirmationCode).not.toBe(b.ok && b.change.confirmationCode);
  });

  it('explains when there is no next sprint', () => {
    const plan = planMoveToNextSprint('PIT-4', null);
    expect(!plan.ok && plan.reason).toMatch(/no upcoming sprint/);
  });

  it('rejects a bad key', () => {
    expect(planMoveToNextSprint('PIT', sprint(1, 'S')).ok).toBe(false);
  });
});

describe('agile API mappers', () => {
  it('keeps boards that can hold sprints: scrum and team-managed "simple", never kanban', () => {
    const page = { values: [{ id: 84, type: 'scrum' }, { id: 92, type: 'kanban' }, { id: '5', type: 'SCRUM' }, { type: 'scrum' }] };
    expect(toSprintBoardIds(page)).toEqual([84, 5]);
    expect(toSprintBoardIds(null)).toEqual([]);
    expect(toSprintBoardIds({ values: 'nope' })).toEqual([]);
  });

  it('team-managed board, as PIT returns it live', () => {
    const page = { maxResults: 50, startAt: 0, total: 1, isLast: true, values: [{ id: 1, name: 'SCRUM board', type: 'simple' }] };
    expect(toSprintBoardIds(page)).toEqual([1]);
  });

  it('future sprints: board order, de-duplicated, non-future dropped, names defaulted', () => {
    const pages = [
      { values: [{ id: 72, state: 'future', name: 'Sprint 2' }, { id: 37, state: 'closed', name: 'Sprint 1' }] },
      { values: [{ id: 72, state: 'future', name: 'Sprint 2' }, { id: 80, state: 'future', name: ' ', startDate: '2027-01-04T09:00:00.000Z' }] },
      { nothing: true },
    ];
    expect(toFutureSprints(pages)).toEqual([
      { id: 72, name: 'Sprint 2', startDate: null },
      { id: 80, name: 'Sprint 80', startDate: '2027-01-04T09:00:00.000Z' },
    ]);
  });
});

// ---------- The Rovo action (Jira mocked) ----------

const jira = vi.hoisted(() => ({
  fetchNextSprint: vi.fn(async (_projectKey: string): Promise<FutureSprint | null> => ({ id: 31, name: 'PIT Sprint 3', startDate: null })),
  moveIssueToSprint: vi.fn(async (_sprintId: number, _issueKey: string) => {}),
}));
vi.mock('../src/jira/client', async () => {
  const actual = await vi.importActual<typeof import('../src/jira/client')>('../src/jira/client');
  return { ...actual, ...jira };
});
vi.mock('../src/storage/snapshots', () => ({}));
vi.mock('../src/raceService', () => ({ isDemo: async () => false }));

const { JiraRequestError } = await import('../src/jira/client');
const { moveToNextSprintAction } = await import('../src/actions/rovoActions');

describe('move-to-next-sprint action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('previews with the sprint name, then moves on the echoed code', async () => {
    const preview = (await moveToNextSprintAction({ issueKey: 'pit-4' })) as { status: string; sprint: string; confirmationCode: string };
    expect(preview).toMatchObject({ status: 'needs_confirmation', issueKey: 'PIT-4', sprint: 'PIT Sprint 3' });
    expect(jira.fetchNextSprint).toHaveBeenCalledWith('PIT');
    expect(jira.moveIssueToSprint).not.toHaveBeenCalled();

    const res = await moveToNextSprintAction({ issueKey: 'PIT-4', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ status: 'done', sprint: 'PIT Sprint 3' });
    expect(jira.moveIssueToSprint).toHaveBeenCalledTimes(1);
    expect(jira.moveIssueToSprint).toHaveBeenCalledWith(31, 'PIT-4');
  });

  it('if the next sprint changed since the preview, asks again instead of moving', async () => {
    const preview = (await moveToNextSprintAction({ issueKey: 'PIT-4' })) as { confirmationCode: string };
    jira.fetchNextSprint.mockResolvedValueOnce({ id: 35, name: 'Hotfix sprint', startDate: '2026-11-20' });
    const res = await moveToNextSprintAction({ issueKey: 'PIT-4', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ status: 'needs_confirmation', sprint: 'Hotfix sprint' });
    expect(jira.moveIssueToSprint).not.toHaveBeenCalled();
  });

  it('no next sprint is explained, a bad key never reaches Jira', async () => {
    jira.fetchNextSprint.mockResolvedValueOnce(null);
    expect(await moveToNextSprintAction({ issueKey: 'PIT-4' })).toMatchObject({ status: 'invalid' });
    expect(await moveToNextSprintAction({ issueKey: 'nope', confirmationCode: 'x' })).toMatchObject({ status: 'invalid' });
    expect(jira.fetchNextSprint).toHaveBeenCalledTimes(1);
    expect(jira.moveIssueToSprint).not.toHaveBeenCalled();
  });

  it('missing scopes or permissions come back as data', async () => {
    jira.fetchNextSprint.mockRejectedValueOnce(new JiraRequestError(403, 'permission_denied', 'scope does not match'));
    expect(await moveToNextSprintAction({ issueKey: 'PIT-4' })).toMatchObject({ error: { code: 'permission_denied' } });
  });
});
