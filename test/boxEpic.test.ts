import { beforeEach, describe, expect, it, vi } from 'vitest';
import { planBoxEpic, undoGroups } from '../src/domain/jiraChanges';
import { toSprintMoves } from '../src/jira/sprint';

const jira = vi.hoisted(() => ({
  fetchEpicSprintWork: vi.fn(async () => [
    { issueKey: 'PIT-12', fromSprintId: 3 },
    { issueKey: 'PIT-9', fromSprintId: 3 },
  ]),
  fetchNextSprint: vi.fn(async () => ({ id: 4, name: 'PIT Sprint 4', startDate: null })),
  moveIssuesToSprint: vi.fn(async () => {}),
}));
const service = vi.hoisted(() => ({ demo: false }));
vi.mock('../src/jira/client', () => jira);
vi.mock('../src/raceService', () => ({ isDemo: async () => service.demo }));

const { boxEpic, undoBox, DEMO_NOTHING_CHANGED } = await import('../src/changes');

beforeEach(() => {
  vi.clearAllMocks();
  service.demo = false;
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('planBoxEpic', () => {
  const next = { id: 4, name: 'Sprint 4', startDate: null };
  it('explains when there is nothing to move or nowhere to move it', () => {
    expect(planBoxEpic('PIT-1', [], next)).toMatchObject({ ok: false, reason: expect.stringMatching(/nothing to move/) });
    expect(planBoxEpic('PIT-1', [{ issueKey: 'PIT-2', fromSprintId: 3 }], null)).toMatchObject({ ok: false, reason: expect.stringMatching(/no upcoming sprint/) });
    expect(planBoxEpic('nope', [], next)).toMatchObject({ ok: false });
  });

  it('sorts the items and binds the code to the items and the sprint', () => {
    const a = planBoxEpic('pit-1', [{ issueKey: 'PIT-10', fromSprintId: 3 }, { issueKey: 'PIT-9', fromSprintId: 3 }], next);
    const b = planBoxEpic('PIT-1', [{ issueKey: 'PIT-9', fromSprintId: 3 }, { issueKey: 'PIT-10', fromSprintId: 3 }], next);
    const c = planBoxEpic('PIT-1', [{ issueKey: 'PIT-9', fromSprintId: 3 }], next);
    if (!a.ok || !b.ok || !c.ok) throw new Error('expected plans');
    expect(a.change.moves!.map((m) => m.issueKey)).toEqual(['PIT-9', 'PIT-10']);
    expect(a.change.summary).toBe('Move 2 open items of PIT-1 from the current sprint into "Sprint 4".');
    expect(a.change.confirmationCode).toBe(b.change.confirmationCode);
    expect(c.change.confirmationCode).not.toBe(a.change.confirmationCode);
  });
});

describe('undoGroups', () => {
  it('groups by origin sprint and drops junk', () => {
    expect(
      undoGroups([
        { issueKey: 'PIT-1', fromSprintId: 3 },
        { issueKey: 'PIT-2', fromSprintId: 2 },
        { issueKey: 'PIT-3', fromSprintId: 3 },
        { issueKey: 'bad key', fromSprintId: 3 },
        { issueKey: 'PIT-4', fromSprintId: -1 },
      ]),
    ).toEqual([
      { sprintId: 3, issueKeys: ['PIT-1', 'PIT-3'] },
      { sprintId: 2, issueKeys: ['PIT-2'] },
    ]);
  });
});

describe('toSprintMoves', () => {
  it('keeps open items in an active sprint, with that sprint id', () => {
    const f = 'customfield_10020';
    const moves = toSprintMoves(
      [
        { key: 'PIT-1', fields: { status: { statusCategory: { key: 'indeterminate' } }, [f]: [{ id: 2, state: 'closed' }, { id: 3, state: 'active' }] } },
        { key: 'PIT-2', fields: { status: { statusCategory: { key: 'done' } }, [f]: [{ id: 3, state: 'active' }] } },
        { key: 'PIT-3', fields: { status: { statusCategory: { key: 'new' } }, [f]: null } },
      ],
      f,
    );
    expect(moves).toEqual([{ issueKey: 'PIT-1', fromSprintId: 3 }]);
  });
});

describe('boxEpic', () => {
  it('previews, then moves all items on the echoed code and returns the undo list', async () => {
    const preview = await boxEpic('PIT-1', undefined);
    expect(preview).toMatchObject({ status: 'needs_confirmation', items: 2, sprint: 'PIT Sprint 4' });
    expect(jira.moveIssuesToSprint).not.toHaveBeenCalled();
    const done = await boxEpic('PIT-1', (preview as { confirmationCode: string }).confirmationCode);
    expect(done).toMatchObject({ status: 'done', undo: [{ issueKey: 'PIT-9', fromSprintId: 3 }, { issueKey: 'PIT-12', fromSprintId: 3 }] });
    expect(jira.moveIssuesToSprint).toHaveBeenCalledWith(4, ['PIT-9', 'PIT-12']);
  });

  it('never writes for a DEMO key, even with the right code', async () => {
    const preview = (await boxEpic('DEMO-1', undefined)) as { confirmationCode: string; demo?: boolean; items: number };
    expect(preview).toMatchObject({ status: 'needs_confirmation', demo: true });
    expect(preview.items).toBeGreaterThan(0);
    const res = await boxEpic('DEMO-1', preview.confirmationCode);
    expect(res).toMatchObject({ status: 'demo', note: expect.stringContaining(DEMO_NOTHING_CHANGED) });
    expect(jira.moveIssuesToSprint).not.toHaveBeenCalled();
    expect(jira.fetchEpicSprintWork).not.toHaveBeenCalled();
  });

  it('never writes while the project is in demo mode', async () => {
    service.demo = true;
    const res = await boxEpic('PIT-1', 'anything');
    expect(res.status).not.toBe('done');
    expect(jira.moveIssuesToSprint).not.toHaveBeenCalled();
  });
});

describe('undoBox', () => {
  it('moves items back per sprint', async () => {
    const res = await undoBox([{ issueKey: 'PIT-9', fromSprintId: 3 }, { issueKey: 'PIT-12', fromSprintId: 3 }]);
    expect(res).toEqual({ status: 'done', items: 2 });
    expect(jira.moveIssuesToSprint).toHaveBeenCalledWith(3, ['PIT-9', 'PIT-12']);
  });

  it('does nothing in demo', async () => {
    expect(await undoBox([{ issueKey: 'DEMO-101', fromSprintId: 4 }])).toEqual({ status: 'demo', items: 1 });
    expect(jira.moveIssuesToSprint).not.toHaveBeenCalled();
  });
});
