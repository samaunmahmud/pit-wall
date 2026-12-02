import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake @forge/api: route`` just builds the path, requestJira answers from a table.
const responses = vi.hoisted(() => new Map<string, { status: number; body: unknown }>());
const requestJira = vi.hoisted(() =>
  vi.fn(async (path: string, _init?: unknown) => {
    const hit = responses.get(path.split('?')[0] ?? path) ?? { status: 404, body: { errorMessages: ['no fake for ' + path] } };
    return {
      ok: hit.status >= 200 && hit.status < 300,
      status: hit.status,
      json: async () => hit.body,
      text: async () => JSON.stringify(hit.body),
    };
  }),
);
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira }), asApp: () => ({ requestJira }) },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ''), ''),
}));

const { fetchFirstCreated, fetchNextSprint, moveIssueToSprint, JiraRequestError } = await import('../src/jira/client');

beforeEach(() => {
  responses.clear();
  requestJira.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('fetchNextSprint (live shapes)', () => {
  it('finds the next sprint on a team-managed "simple" board, without a type filter', async () => {
    responses.set('/rest/agile/1.0/board', { status: 200, body: { values: [{ id: 1, type: 'simple' }] } });
    responses.set('/rest/agile/1.0/board/1/sprint', {
      status: 200,
      body: { values: [{ id: 3, state: 'future', name: 'PIT Sprint 3', startDate: '2026-12-07T09:00:00.000Z' }, { id: 2, state: 'future', name: 'PIT Sprint 2', startDate: '2026-11-23T09:00:00.000Z' }] },
    });
    expect(await fetchNextSprint('PIT')).toEqual({ id: 2, name: 'PIT Sprint 2', startDate: '2026-11-23T09:00:00.000Z' });
    const boardCall = String(requestJira.mock.calls[0]?.[0]);
    expect(boardCall).toContain('projectKeyOrId=PIT');
    expect(boardCall).not.toContain('type=');
  });

  it('a board with sprints off (400) is skipped, not an error', async () => {
    responses.set('/rest/agile/1.0/board', { status: 200, body: { values: [{ id: 1, type: 'simple' }] } });
    responses.set('/rest/agile/1.0/board/1/sprint', { status: 400, body: { errorMessages: ['The board does not support sprints'] } });
    expect(await fetchNextSprint('PIT')).toBeNull();
  });

  it('missing scopes still surface as an error', async () => {
    responses.set('/rest/agile/1.0/board', { status: 403, body: {} });
    await expect(fetchNextSprint('PIT')).rejects.toBeInstanceOf(JiraRequestError);
  });
});

describe('moveIssueToSprint', () => {
  it('posts the issue key to the sprint and accepts 204', async () => {
    responses.set('/rest/agile/1.0/sprint/2/issue', { status: 204, body: null });
    await moveIssueToSprint(2, 'PIT-4');
    expect(requestJira).toHaveBeenCalledWith('/rest/agile/1.0/sprint/2/issue', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ issues: ['PIT-4'] }),
    }));
  });
});

describe('fetchFirstCreated', () => {
  it('asks for one issue, oldest first, and returns its created date', async () => {
    responses.set('/rest/api/3/search/jql', { status: 200, body: { issues: [{ fields: { created: '2026-11-09T21:07:47.724+0000' } }] } });
    expect(await fetchFirstCreated('PIT')).toBe('2026-11-09T21:07:47.724+0000');
    const body = JSON.parse(String((requestJira.mock.calls[0]?.[1] as { body: string }).body));
    expect(body).toMatchObject({ jql: 'project = "PIT" ORDER BY created ASC', maxResults: 1, fields: ['created'] });
  });

  it('is null for an empty project', async () => {
    responses.set('/rest/api/3/search/jql', { status: 200, body: { issues: [] } });
    expect(await fetchFirstCreated('PIT')).toBeNull();
  });
});
