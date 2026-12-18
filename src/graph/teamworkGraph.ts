import api from '@forge/api';
import { issueAri, issueIdFromAri, summarizeEpicContext, type EpicContext, type LinkRelation, type RaceContext } from '../domain/context';
import type { Epic } from '../domain/types';
import { fetchEpicIssueLinks, fetchIssueRefs } from '../jira/client';

/**
 * Teamwork Graph: the organisational context around the release's epics.
 *
 * Constraints (Teamwork Graph docs, Dec 2026):
 *  - Preview API, only for apps installed in Jira or Confluence, and installing
 *    with graph scopes needs an organisation admin.
 *  - api.asUser().requestTeamworkGraph(...) only, so never from scheduled
 *    triggers: called from the getContext resolver while someone has the page open.
 *  - New apps use curated queries (no raw Cypher). jiraWorkItemHierarchy takes a
 *    work item ARI and needs read:graph:issue:jira. A missing scope returns empty
 *    results, not an error.
 *  - Curated queries return at most 25 per field.
 *  - Results are permission-filtered for the user, and so is the Jira lookup after.
 */

/** Off unless the Forge variable PIT_WALL_TWG is "on" (forge variables set -e production PIT_WALL_TWG on). */
export const teamworkGraphEnabled = () => process.env.PIT_WALL_TWG === 'on';

/** Enough for a release's epics in one request (three fields per epic). */
const MAX_EPICS = 12;

const RELATIONS: Record<LinkRelation, string> = { blocked_by: 'BLOCKED_BY', linked: 'LINKED' };

/**
 * Field families per epic. The preview backend fails the `kinds:` filter on most
 * fields ("In evaluation not implemented yet", Dec 2026), so each epic is also
 * asked without it (`any`): every related work item, children included. Children
 * are dropped afterwards and Jira's own issue links name the blockers.
 */
const FAMILIES = ['blocked_by', 'linked', 'any'] as const;
type Family = (typeof FAMILIES)[number];
const kindsArg = (f: Family) => (f === 'any' ? '' : `kinds: [${RELATIONS[f]}], `);

interface HierarchyField {
  edges?: { node?: { id?: string } | null }[] | null;
}

/** One GraphQL request: per epic, the work it is blocked by and the work linked to it. */
export function buildEpicLinksQuery(cloudId: string, epics: { id: string }[]): string {
  const fields = epics.flatMap((e, i) =>
    FAMILIES.map(
      (f) => `${f}_${i}: jiraWorkItemHierarchy(id: "${issueAri(cloudId, e.id)}", ${kindsArg(f)}first: 25) { edges { node { ... on JiraWorkItem { id } } } }`,
    ),
  );
  return `query pitWall_epicLinks {\n  ${fields.join('\n  ')}\n}`;
}

/** Issue ids per epic from the response, by relation. Unknown shapes are skipped. */
export function parseEpicLinks(data: Record<string, HierarchyField | null | undefined>, epics: { key: string }[]) {
  return epics.map((e, i) => ({
    epicKey: e.key,
    links: FAMILIES.flatMap((f) =>
      (data[`${f}_${i}`]?.edges ?? [])
        .map((edge) => issueIdFromAri(edge?.node?.id ?? ''))
        .filter((id): id is string => !!id)
        .map((issueId) => ({ issueId, relation: (f === 'blocked_by' ? 'blocked_by' : 'linked') as LinkRelation })),
    ),
  }));
}

/**
 * The release's context, as the user. Any failure (scope not granted, preview
 * API unavailable, odd response) returns `available: false`: the wall then shows
 * nothing extra, never an error.
 */
export async function fetchRaceContext(projectKey: string, cloudId: string | undefined, epics: Epic[]): Promise<RaceContext> {
  const withIds = epics.filter((e): e is Epic & { id: string } => !!e.id).slice(0, MAX_EPICS);
  if (!cloudId || withIds.length === 0) return { available: false, epics: [] };
  try {
    const res = await api.asUser().requestTeamworkGraph(buildEpicLinksQuery(cloudId, withIds));
    const body = (await res.json()) as {
      data?: Record<string, HierarchyField | null> | null;
      errors?: { message?: string; path?: (string | number)[]; extensions?: { errorType?: string; classification?: string } }[];
    };
    if (!body.data) {
      console.warn(`Teamwork Graph ${projectKey}: no data (${body.errors?.map((e) => e.message).join('; ') ?? 'no errors given'})`);
      return { available: false, epics: [] };
    }
    if (body.errors?.length) {
      // Distinct messages, the field they hit and their type: no issue content, only ARIs at most.
      const kinds = new Map<string, number>();
      for (const e of body.errors) {
        const field = String(e.path?.[0] ?? '?').replace(/_\d+$/, '');
        const k = `${field}: ${e.extensions?.errorType ?? e.extensions?.classification ?? ''} ${(e.message ?? '').slice(0, 160)}`;
        kinds.set(k, (kinds.get(k) ?? 0) + 1);
      }
      console.warn(`Teamwork Graph ${projectKey}: partial errors: ${body.errors.length}; ${[...kinds].map(([k, n]) => `${n}× ${k}`).join(' | ')}`);
    }
    const perEpic = parseEpicLinks(body.data, withIds);
    const [refList, issueLinks] = await Promise.all([
      fetchIssueRefs(perEpic.flatMap((p) => p.links.map((l) => l.issueId))),
      fetchEpicIssueLinks(withIds.map((e) => e.key)),
    ]);
    const refs = new Map(refList.map((r) => [r.id, r]));
    const out: EpicContext[] = [];
    let fromJiraOnly = 0;
    for (const p of perEpic) {
      const own = issueLinks.get(p.epicKey) ?? [];
      const blockedBy = new Set(own.filter((l) => l.relation === 'blocked_by').map((l) => l.key));
      const fromGraph = p.links.flatMap((l) => {
        const r = refs.get(l.issueId);
        // The epic's own stories come back from the unfiltered field: they are the race, not context.
        if (!r || r.key === p.epicKey || r.parentKey === p.epicKey) return [];
        const relation: LinkRelation = l.relation === 'blocked_by' || blockedBy.has(r.key) ? 'blocked_by' : 'linked';
        return [{ key: r.key, projectKey: r.projectKey, open: r.open, relation }];
      });
      const seen = new Set(fromGraph.map((w) => w.key));
      const extra = own.filter((l) => !seen.has(l.key));
      fromJiraOnly += extra.length;
      const c = summarizeEpicContext(projectKey, p.epicKey, [...fromGraph, ...extra]);
      if (c) out.push(c);
    }
    // Counts only, so it is safe in forge logs.
    const answered = FAMILIES.map((f) => `${f} ${withIds.filter((_, i) => body.data![`${f}_${i}`]).length}/${withIds.length}`).join(', ');
    const raw = perEpic.map((p) => `${p.epicKey}:${p.links.length}`).join(' ');
    console.log(`Teamwork Graph ${projectKey}: epics=${withIds.length} withLinks=${out.length} links=${out.reduce((n, c) => n + c.links.length, 0)} answered=[${answered}] graphIds=[${raw}] resolved=${refs.size} fromJiraLinksOnly=${fromJiraOnly}`);
    return { available: true, epics: out };
  } catch (err) {
    console.warn(`Teamwork Graph ${projectKey}: unavailable`, err);
    return { available: false, epics: [] };
  }
}
