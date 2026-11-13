import { describe, expect, it } from 'vitest';
import { describeSprintReport, findSprintFieldId, toActiveSprint, type SprintReport } from '../src/jira/sprint';

const FIELD = 'customfield_10020';
const sprintA = { id: 7, name: 'PIT Sprint 7', state: 'active', boardId: 2, endDate: '2026-11-19T17:00:00.000Z' };
const sprintB = { id: 9, name: 'Other board sprint', state: 'active', boardId: 5, endDate: '2026-11-17T17:00:00.000Z' };
const closed = { id: 6, name: 'PIT Sprint 6', state: 'closed', endDate: '2026-11-05T17:00:00.000Z' };

const issue = (key: string, done: boolean, sprints: unknown) => ({
  key,
  fields: { status: { statusCategory: { key: done ? 'done' : 'indeterminate' } }, [FIELD]: sprints },
});

const report = (): SprintReport => ({ issues: 0, activeSprints: 0, noSprintValue: 0, sprintWithoutEndDate: 0 });

describe('findSprintFieldId', () => {
  it('finds the field by its Jira Software type, whatever its id', () => {
    const fields = [
      { id: 'summary', name: 'Summary', custom: false, schema: {} },
      { id: 'customfield_10777', name: 'Sprint (renamed)', custom: true, schema: { custom: 'com.pyxis.greenhopper.jira:gh-sprint' } },
    ];
    expect(findSprintFieldId(fields)).toBe('customfield_10777');
  });

  it('falls back to a custom field named Sprint', () => {
    expect(findSprintFieldId([{ id: 'customfield_10020', name: 'Sprint', custom: true }])).toBe('customfield_10020');
  });

  it('is null when the site has no Sprint field or the payload is junk', () => {
    expect(findSprintFieldId([{ id: 'summary', name: 'Summary', custom: false }])).toBeNull();
    expect(findSprintFieldId({ error: 'nope' })).toBeNull();
  });
});

describe('toActiveSprint', () => {
  it('counts done and total work in the active sprint, ignoring closed sprints the issue carried over from', () => {
    const r = report();
    const sprint = toActiveSprint(
      [issue('PIT-1', true, [closed, sprintA]), issue('PIT-2', false, [sprintA]), issue('PIT-3', false, [sprintA])],
      FIELD,
      r,
    );
    expect(sprint).toEqual({ name: 'PIT Sprint 7', endDate: sprintA.endDate, total: 3, done: 1 });
    expect(r).toEqual({ issues: 3, activeSprints: 1, noSprintValue: 0, sprintWithoutEndDate: 0 });
  });

  it('picks the sprint holding most of the project work when boards overlap', () => {
    const sprint = toActiveSprint(
      [issue('PIT-1', false, [sprintB]), issue('PIT-2', false, [sprintA]), issue('PIT-3', false, [sprintA])],
      FIELD,
    );
    expect(sprint?.name).toBe('PIT Sprint 7');
  });

  it('breaks a tie with the sprint that ends first', () => {
    const sprint = toActiveSprint([issue('PIT-1', false, [sprintA]), issue('PIT-2', false, [sprintB])], FIELD);
    expect(sprint?.name).toBe('Other board sprint');
  });

  it('skips missing values and sprints without an end date, and reports them', () => {
    const r = report();
    const sprint = toActiveSprint(
      [issue('PIT-1', false, null), issue('PIT-2', false, [{ ...sprintA, endDate: undefined }]), { key: 'PIT-3' }],
      FIELD,
      r,
    );
    expect(sprint).toBeNull();
    expect(r).toEqual({ issues: 3, activeSprints: 0, noSprintValue: 2, sprintWithoutEndDate: 1 });
    expect(describeSprintReport('PIT', r, false)).toBe(
      'Jira sprint PIT: issues=3 activeSprints=0 found=false noSprintValue=2 sprintWithoutEndDate=1',
    );
  });
});
