import { beforeEach, describe, expect, it, vi } from 'vitest';

const graph = vi.hoisted(() => ({ requestTeamworkGraph: vi.fn() }));
vi.mock('@forge/api', () => ({ default: { asUser: () => graph }, route: () => '' }));
vi.mock('../src/jira/client', () => ({
  fetchIssueRefs: vi.fn(async (ids: string[]) =>
    ids.map((id) => ({
      id,
      key: { '501': 'OPS-7', '503': 'OPS-9', '504': 'PIT-41' }[id] ?? 'PIT-40',
      projectKey: id === '501' || id === '503' ? 'OPS' : 'PIT',
      open: true,
      parentKey: id === '504' ? 'PIT-3' : null,
    })),
  ),
  fetchEpicIssueLinks: vi.fn(async () => new Map()),
}));

import { buildEpicLinksQuery, fetchRaceContext, parseEpicLinks } from '../src/graph/teamworkGraph';
import { fetchEpicIssueLinks } from '../src/jira/client';

const ownLinks = (m: Record<string, { key: string; relation: 'blocked_by' | 'linked' }[]>) =>
  vi.mocked(fetchEpicIssueLinks).mockResolvedValueOnce(
    new Map(Object.entries(m).map(([k, ls]) => [k, ls.map((l) => ({ ...l, projectKey: l.key.split('-')[0]!, open: true }))])),
  );

const CLOUD = 'aa77f774-0000-0000-0000-000000000000';
const ari = (id: string) => `ari:cloud:jira:${CLOUD}:issue/${id}`;
const epics = [{ key: 'PIT-3', summary: 'Mobile checkout', id: '10' }, { key: 'PIT-4', summary: 'Fraud signals', id: '11' }];
const json = (body: unknown) => ({ json: async () => body });

describe('Teamwork Graph query', () => {
  it('asks for blockers and links of every epic in one request, by ARI', () => {
    const q = buildEpicLinksQuery(CLOUD, epics);
    expect(q).toContain(`blocked_by_0: jiraWorkItemHierarchy(id: "${ari('10')}", kinds: [BLOCKED_BY], first: 25)`);
    expect(q).toContain(`linked_1: jiraWorkItemHierarchy(id: "${ari('11')}", kinds: [LINKED], first: 25)`);
    expect(q).toContain(`any_0: jiraWorkItemHierarchy(id: "${ari('10')}", first: 25)`);
  });

  it('reads issue ids back per epic and skips nodes it does not understand', () => {
    const parsed = parseEpicLinks({ blocked_by_0: { edges: [{ node: { id: ari('501') } }, { node: null }, { node: { id: 'nonsense' } }] }, linked_0: null }, epics);
    expect(parsed[0]).toEqual({ epicKey: 'PIT-3', links: [{ issueId: '501', relation: 'blocked_by' }] });
    expect(parsed[1]).toEqual({ epicKey: 'PIT-4', links: [] });
  });
});

describe('fetchRaceContext', () => {
  beforeEach(() => graph.requestTeamworkGraph.mockReset());

  it('turns graph links into wall context', async () => {
    graph.requestTeamworkGraph.mockResolvedValue(json({ data: { blocked_by_0: { edges: [{ node: { id: ari('501') } }] }, linked_1: { edges: [{ node: { id: ari('502') } }] } } }));
    const c = await fetchRaceContext('PIT', CLOUD, epics);
    expect(c.available).toBe(true);
    expect(c.epics.map((e) => [e.epicKey, e.chip])).toEqual([['PIT-3', 'Blocked by OPS'], ['PIT-4', '1 linked']]);
  });

  it('reads the unfiltered field when kinds fail: drops the epic\'s own children, and Jira\'s links name the blocker', async () => {
    graph.requestTeamworkGraph.mockResolvedValue(
      json({ data: { blocked_by_0: null, linked_0: null, any_0: { edges: [{ node: { id: ari('503') } }, { node: { id: ari('504') } }] } }, errors: [{ message: 'In evaluation not implemented yet' }] }),
    );
    ownLinks({ 'PIT-3': [{ key: 'OPS-9', relation: 'blocked_by' }] });
    const c = await fetchRaceContext('PIT', CLOUD, epics);
    expect(c.epics).toHaveLength(1);
    expect(c.epics[0]).toMatchObject({ epicKey: 'PIT-3', chip: 'Blocked by OPS' });
    expect(c.epics[0]!.links.map((l) => l.key)).toEqual(['OPS-9']);
  });

  it("adds the epic's own Jira links the graph page left out", async () => {
    graph.requestTeamworkGraph.mockResolvedValue(json({ data: { any_0: { edges: [] }, any_1: { edges: [] } } }));
    ownLinks({ 'PIT-3': [{ key: 'OPS-9', relation: 'blocked_by' }], 'PIT-4': [{ key: 'OPS-2', relation: 'linked' }] });
    const c = await fetchRaceContext('PIT', CLOUD, epics);
    expect(c.epics.map((e) => [e.epicKey, e.chip, e.line])).toEqual([
      ['PIT-3', 'Blocked by OPS', 'Linked: 1 open blocker in OPS.'],
      ['PIT-4', '1 linked', 'Linked: 1 related item in OPS.'],
    ]);
  });

  it('falls back quietly when the graph errors or answers without data', async () => {
    graph.requestTeamworkGraph.mockRejectedValueOnce(new Error('scope not granted'));
    expect(await fetchRaceContext('PIT', CLOUD, epics)).toEqual({ available: false, epics: [] });
    graph.requestTeamworkGraph.mockResolvedValueOnce(json({ data: null, errors: [{ message: 'Preview API unavailable' }] }));
    expect(await fetchRaceContext('PIT', CLOUD, epics)).toEqual({ available: false, epics: [] });
  });

  it('does not call the graph without a cloud id or epic ids', async () => {
    expect(await fetchRaceContext('PIT', undefined, epics)).toEqual({ available: false, epics: [] });
    expect(await fetchRaceContext('PIT', CLOUD, [{ key: 'PIT-3', summary: 'x' }])).toEqual({ available: false, epics: [] });
    expect(graph.requestTeamworkGraph).not.toHaveBeenCalled();
  });
});
