import { describe, expect, it } from 'vitest';
import { describeReport, emptyReport, toCategory, toEpic, toWorkItem, type RawIssue } from '../src/jira/mapping';

const NOW = new Date('2026-11-10T12:00:00Z');

function issue(fields: Partial<NonNullable<RawIssue['fields']>> = {}, changelog?: RawIssue['changelog']): RawIssue {
  return {
    key: 'PIT-1',
    fields: {
      summary: 'Checkout flow',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      issuetype: { name: 'Story' },
      parent: { key: 'PIT-100', fields: { issuetype: { name: 'Epic' } } },
      created: '2026-10-01T09:00:00.000+0000',
      resolutiondate: null,
      assignee: { accountId: 'abc' },
      labels: [],
      ...fields,
    },
    changelog: changelog ?? { histories: [] },
  };
}

const status = (created: string, from: string, to: string) => ({
  created,
  items: [{ field: 'status', fromString: from, toString: to }],
});

describe('toCategory', () => {
  it('maps the three Jira status-category keys', () => {
    expect(toCategory('new')).toBe('todo');
    expect(toCategory('indeterminate')).toBe('in_progress');
    expect(toCategory('done')).toBe('done');
  });

  it('returns null for anything else so the caller can count it', () => {
    expect(toCategory('undefined')).toBeNull();
    expect(toCategory(undefined)).toBeNull();
  });
});

describe('toWorkItem', () => {
  it('maps a complete issue without flagging anything', () => {
    const report = emptyReport();
    expect(toWorkItem(issue(), report, NOW)).toEqual({
      key: 'PIT-1',
      summary: 'Checkout flow',
      epicKey: 'PIT-100',
      statusCategory: 'in_progress',
      statusName: 'In Progress',
      created: '2026-10-01T09:00:00.000+0000',
      resolved: null,
      blockedSince: null,
      reopenCount: 0,
      assigneeId: 'abc',
    });
    expect(report).toEqual({ ...emptyReport(), issues: 1, assigned: 1 });
  });

  it('survives an issue with almost no fields', () => {
    const report = emptyReport();
    const item = toWorkItem({ key: 'PIT-9', fields: null }, report, NOW);
    expect(item).toMatchObject({
      key: 'PIT-9',
      summary: 'PIT-9',
      epicKey: null,
      statusCategory: 'todo',
      statusName: 'Unknown',
      created: NOW.toISOString(),
      assigneeId: null,
    });
    expect(report).toMatchObject({ issues: 1, noParent: 1, unknownStatusCategory: 1, missingCreated: 1, noChangelog: 1 });
  });

  it('treats null labels as none instead of crashing', () => {
    expect(toWorkItem(issue({ labels: null }), emptyReport(), NOW).blockedSince).toBeNull();
  });

  it('falls back to the status name when the category is missing', () => {
    const report = emptyReport();
    const item = toWorkItem(issue({ status: { name: 'Closed' }, resolutiondate: '2026-10-05T10:00:00.000+0000' }), report, NOW);
    expect(item.statusCategory).toBe('done');
    expect(report.unknownStatusCategory).toBe(1);
  });

  it('uses the done transition when a done issue has no resolution date', () => {
    const report = emptyReport();
    const item = toWorkItem(
      issue({ status: { name: 'Done', statusCategory: { key: 'done' } } }, {
        histories: [
          status('2026-10-03T10:00:00.000+0000', 'To Do', 'Done'),
          status('2026-10-04T10:00:00.000+0000', 'Done', 'In Progress'),
          status('2026-10-08T10:00:00.000+0000', 'In Progress', 'Done'),
        ],
      }),
      report,
      NOW,
    );
    expect(item.resolved).toBe('2026-10-08T10:00:00.000+0000');
    expect(item.reopenCount).toBe(1);
    expect(report).toMatchObject({ doneWithoutResolutionDate: 1, reopened: 1 });
  });

  it('ignores a stale resolution date on an issue that is no longer done', () => {
    const item = toWorkItem(issue({ resolutiondate: '2026-10-05T10:00:00.000+0000' }), emptyReport(), NOW);
    expect(item.resolved).toBeNull();
  });

  it('dates a blocker from the latest move into a blocked status', () => {
    const report = emptyReport();
    const item = toWorkItem(
      issue({ status: { name: 'Blocked', statusCategory: { key: 'indeterminate' } } }, {
        histories: [
          status('2026-10-02T10:00:00.000+0000', 'To Do', 'Blocked'),
          status('2026-10-03T10:00:00.000+0000', 'Blocked', 'In Progress'),
          status('2026-10-06T10:00:00.000+0000', 'In Progress', 'Blocked'),
        ],
      }),
      report,
      NOW,
    );
    expect(item.blockedSince).toBe('2026-10-06T10:00:00.000+0000');
    expect(report.blocked).toBe(1);
  });

  it('dates a "blocked" label with no history from the created date', () => {
    const item = toWorkItem(issue({ labels: ['Blocked'] }), emptyReport(), NOW);
    expect(item.blockedSince).toBe('2026-10-01T09:00:00.000+0000');
  });

  it('tolerates history entries with no items', () => {
    const item = toWorkItem(issue({}, { histories: [{ created: '2026-10-02T10:00:00.000+0000' }] }), emptyReport(), NOW);
    expect(item.reopenCount).toBe(0);
  });
});

describe('toEpic', () => {
  it('uses the key when the summary is blank', () => {
    expect(toEpic({ key: 'PIT-100', fields: { summary: '  ' } })).toEqual({ key: 'PIT-100', summary: 'PIT-100' });
  });
});

describe('describeReport', () => {
  it('lists only the counts that are non-zero', () => {
    const r = { ...emptyReport(), issues: 133, noParent: 2, blocked: 5 };
    expect(describeReport('PIT', r)).toBe('Jira mapping PIT: issues=133 noParent=2 blocked=5');
  });

  it('never includes issue content or people', () => {
    const report = emptyReport();
    toWorkItem(issue({ summary: 'Secret plan', assignee: { accountId: 'user-123' } }), report, NOW);
    const line = describeReport('PIT', report);
    expect(line).not.toMatch(/Secret|user-123|PIT-1\b/);
  });
});

describe('blocked detection with race-setup rules', () => {
  const H = (created: string, field: string, fromString: string | null, toString: string | null) => ({
    created,
    items: [{ field, fromString, toString }],
  });

  it('dates a blocked label from when it was added, not later label edits', () => {
    const raw = issue({ labels: ['blocked', 'frontend'] }, {
      histories: [
        H('2026-10-20T09:00:00.000+0000', 'labels', '', 'blocked'),
        H('2026-10-25T09:00:00.000+0000', 'labels', 'blocked', 'blocked frontend'),
      ],
    });
    expect(toWorkItem(raw, emptyReport(), NOW).blockedSince).toBe('2026-10-20T09:00:00.000+0000');
  });

  it('uses custom statuses and labels', () => {
    const rules = { statuses: ['On hold'], labels: ['waiting-on-vendor'] };
    const held = issue({ status: { name: 'On Hold', statusCategory: { key: 'indeterminate' } } }, {
      histories: [H('2026-10-22T09:00:00.000+0000', 'status', 'In Progress', 'On Hold')],
    });
    expect(toWorkItem(held, emptyReport(), NOW, rules).blockedSince).toBe('2026-10-22T09:00:00.000+0000');
    expect(toWorkItem(held, emptyReport(), NOW).blockedSince).toBeNull();

    const vendor = issue({ labels: ['waiting-on-vendor'] });
    expect(toWorkItem(vendor, emptyReport(), NOW, rules).blockedSince).not.toBeNull();
    expect(toWorkItem(issue({ labels: ['blocked'] }), emptyReport(), NOW, rules).blockedSince).toBeNull();
  });

  it('counts nothing as blocked with empty rules', () => {
    const report = emptyReport();
    toWorkItem(issue({ labels: ['blocked'], status: { name: 'Blocked' } }), report, NOW, { statuses: [], labels: [] });
    expect(report.blocked).toBe(0);
  });
});
