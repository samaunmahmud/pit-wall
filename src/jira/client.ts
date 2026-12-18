import { DEFAULT_BLOCKED_RULES, type BlockedRules } from '../domain/blocked';
import api, { route } from '@forge/api';
import { failureCodeFromStatus, type FailureCode } from '../domain/failure';
import type { Epic, WorkItem } from '../domain/types';
import type { ActiveSprint } from '../domain/qualifying';
import { SPRINT_MOVE_BATCH, pickNextSprint, type AdfDoc, type FutureSprint, type SprintMove } from '../domain/jiraChanges';
import { describeReport, emptyReport, toEpic, toWorkItem, type RawIssue } from './mapping';
import { pagingExhausted, WORK_ITEMS_LIMIT, type PagingLimit } from './paging';
import {
  describeSprintReport,
  findSprintFieldId,
  toActiveSprint,
  toFutureSprints,
  toSprintBoardIds,
  toSprintMoves,
  type RawSprintIssue,
  type SprintReport,
} from './sprint';

/**
 * Thin Jira REST layer. Everything Jira-shaped is converted to domain types here,
 * so the rest of the app never touches raw API payloads.
 *
 * Uses the enhanced search endpoint (POST /rest/api/3/search/jql) with
 * nextPageToken pagination.
 */

type Requester = 'app' | 'user';

/** A failed Jira call, already mapped to a domain failure code. */
export class JiraRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: FailureCode,
    detail: string,
  ) {
    super(`Jira request failed (${status}): ${detail}`);
    this.name = 'JiraRequestError';
  }
}

/**
 * Jira answers a JQL search on a project you can't browse with a 400 saying the
 * project "does not exist", so it doesn't leak which projects exist. For a project
 * page we're already inside, that means missing Browse Projects permission.
 */
const HIDDEN_PROJECT = /does not exist for the field 'project'/i;

async function toJiraError(res: { status: number; text(): Promise<string> }): Promise<JiraRequestError> {
  const body = await res.text().catch(() => '');
  const code = res.status === 400 && HIDDEN_PROJECT.test(body) ? 'permission_denied' : failureCodeFromStatus(res.status);
  return new JiraRequestError(res.status, code, body.slice(0, 500));
}

const FIELDS = ['summary', 'status', 'issuetype', 'parent', 'created', 'resolutiondate', 'assignee', 'labels'];

interface SearchPage<T> {
  issues: T[];
  /** True when the search stopped at its limit with more pages left. */
  truncated: boolean;
}

async function searchJqlPaged<T = RawIssue>(
  jql: string,
  as: Requester,
  expandChangelog = false,
  fields = FIELDS,
  limit: PagingLimit | null = null,
): Promise<SearchPage<T>> {
  const out: T[] = [];
  let nextPageToken: string | undefined;
  const client = as === 'app' ? api.asApp() : api.asUser();
  const started = Date.now();
  do {
    if (limit && out.length > 0 && pagingExhausted(out.length, Date.now() - started, limit)) {
      return { issues: out, truncated: true };
    }
    const res = await client.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql,
        fields,
        maxResults: 100,
        nextPageToken,
        ...(expandChangelog ? { expand: 'changelog' } : {}),
      }),
    });
    if (!res.ok) throw await toJiraError(res);
    const body = (await res.json()) as { issues?: T[]; nextPageToken?: string; isLast?: boolean };
    out.push(...(body.issues ?? []));
    nextPageToken = body.isLast ? undefined : body.nextPageToken;
  } while (nextPageToken);
  return { issues: out, truncated: false };
}

async function searchJql<T = RawIssue>(jql: string, as: Requester, expandChangelog = false, fields = FIELDS): Promise<T[]> {
  return (await searchJqlPaged<T>(jql, as, expandChangelog, fields)).issues;
}

export async function fetchEpics(projectKey: string, as: Requester = 'user'): Promise<Epic[]> {
  const raw = await searchJql(`project = "${projectKey}" AND issuetype = Epic ORDER BY created ASC`, as);
  return raw.map(toEpic);
}

export interface WorkItemsLoad {
  /** Oldest first. */
  items: WorkItem[];
  /** True when the project was too big to read in one load; the oldest items were left out. */
  truncated: boolean;
}

/**
 * The project's work items, oldest first. Paged newest first, so on a project too
 * big for one load (paging.ts) it's the oldest, mostly finished, items that are
 * left out rather than the open work the race is about.
 */
export async function fetchWorkItems(
  projectKey: string,
  as: Requester = 'user',
  rules: BlockedRules = DEFAULT_BLOCKED_RULES,
): Promise<WorkItemsLoad> {
  const { issues, truncated } = await searchJqlPaged(
    `project = "${projectKey}" AND issuetype != Epic ORDER BY created DESC`,
    as,
    true,
    FIELDS,
    WORK_ITEMS_LIMIT,
  );
  const report = emptyReport();
  const now = new Date();
  const items = issues.reverse().map((r) => toWorkItem(r, report, now, rules));
  // Counts only, never issue content or people, so it is safe in forge logs.
  console.log(`${describeReport(projectKey, report)}${truncated ? ' truncated=true' : ''}`);
  return { items, truncated };
}

/**
 * When the project's first issue was created, or null for an empty project. One
 * single-result search, so race setup can show the automatic start without
 * loading every issue.
 */
export async function fetchFirstCreated(projectKey: string, as: Requester = 'user'): Promise<string | null> {
  const client = as === 'app' ? api.asApp() : api.asUser();
  const res = await client.requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql: `project = "${projectKey}" ORDER BY created ASC`, fields: ['created'], maxResults: 1 }),
  });
  if (!res.ok) throw await toJiraError(res);
  const body = (await res.json()) as { issues?: { fields?: { created?: unknown } }[] };
  const created = body.issues?.[0]?.fields?.created;
  return typeof created === 'string' ? created : null;
}

/** Key, project and open/done for issues by id (as the user, so only what they may see). For Teamwork Graph results. */
export async function fetchIssueRefs(ids: string[]): Promise<{ id: string; key: string; projectKey: string; open: boolean; parentKey: string | null }[]> {
  const clean = [...new Set(ids.filter((i) => /^\d+$/.test(i)))].slice(0, 100);
  if (clean.length === 0) return [];
  const raw = await searchJql<RawIssue & { fields?: { project?: { key?: string } } }>(
    `id in (${clean.join(',')})`,
    'user',
    false,
    ['project', 'status', 'parent'],
  );
  return raw.map((r) => ({
    id: String(r.id),
    key: r.key,
    projectKey: r.fields?.project?.key ?? r.key.split('-')[0]!,
    open: r.fields?.status?.statusCategory?.key !== 'done',
    parentKey: r.fields?.parent?.key ?? null,
  }));
}

type LinkedIssue = { key?: string; fields?: { status?: { statusCategory?: { key?: string } } } };
interface RawLinks {
  key: string;
  fields?: { issuelinks?: { type?: { inward?: string }; inwardIssue?: LinkedIssue; outwardIssue?: LinkedIssue }[] };
}

export interface EpicIssueLink {
  key: string;
  projectKey: string;
  open: boolean;
  relation: 'blocked_by' | 'linked';
}

/**
 * Per epic, the work items its own Jira issue links point at, as the user. They say
 * which graph links are blockers, and they fill in links the graph's 25-item page
 * leaves out when an epic's own children crowd it.
 */
export async function fetchEpicIssueLinks(epicKeys: string[]): Promise<Map<string, EpicIssueLink[]>> {
  const keys = epicKeys.filter((k) => /^[A-Z][A-Z0-9_]*-\d+$/.test(k)).slice(0, 100);
  const out = new Map<string, EpicIssueLink[]>();
  if (keys.length === 0) return out;
  const raw = await searchJql<RawLinks>(`key in (${keys.join(',')})`, 'user', false, ['issuelinks']);
  for (const r of raw) {
    const links = (r.fields?.issuelinks ?? []).flatMap((l): EpicIssueLink[] => {
      const other = l.inwardIssue ?? l.outwardIssue;
      if (!other?.key) return [];
      // An inward link reads "<epic> is blocked by <other>" when its type's inward words say so.
      const blocked = !!l.inwardIssue && /blocked by/i.test(l.type?.inward ?? '');
      return [{
        key: other.key,
        projectKey: other.key.split('-')[0]!,
        open: other.fields?.status?.statusCategory?.key !== 'done',
        relation: blocked ? 'blocked_by' : 'linked',
      }];
    });
    out.set(r.key, links);
  }
  return out;
}

/**
 * The project's active sprint, or null when it has none (sprints switched off,
 * no board, nothing started). Uses only issue search and the field list, so it
 * needs no Jira Software scopes. Qualifying is secondary to the race view, so
 * any failure here logs and returns null rather than failing the whole load.
 */
async function sprintFieldId(as: Requester): Promise<string | null> {
  const client = as === 'app' ? api.asApp() : api.asUser();
  const res = await client.requestJira(route`/rest/api/3/field`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw await toJiraError(res);
  return findSprintFieldId(await res.json());
}

/** An epic's open items in an active sprint, with the sprint each sits in (see toSprintMoves). */
export async function fetchEpicSprintWork(epicKey: string): Promise<SprintMove[]> {
  const fieldId = await sprintFieldId('user');
  if (!fieldId) return [];
  const issues = await searchJql<RawSprintIssue>(
    `parent = "${epicKey}" AND statusCategory != Done AND sprint in openSprints()`,
    'user',
    false,
    ['status', fieldId],
  );
  const moves = toSprintMoves(issues, fieldId);
  console.log(`Jira box ${epicKey}: inSprint=${moves.length}`);
  return moves;
}

export async function fetchActiveSprint(projectKey: string, as: Requester = 'user'): Promise<ActiveSprint | null> {
  try {
    const fieldId = await sprintFieldId(as);
    if (!fieldId) {
      console.log(`Jira sprint ${projectKey}: no Sprint field on this site`);
      return null;
    }
    const issues = await searchJql<RawSprintIssue>(
      `project = "${projectKey}" AND issuetype != Epic AND sprint in openSprints()`,
      as,
      false,
      ['status', fieldId],
    );
    const report: SprintReport = { issues: 0, activeSprints: 0, noSprintValue: 0, sprintWithoutEndDate: 0 };
    const sprint = toActiveSprint(issues, fieldId, report);
    console.log(describeSprintReport(projectKey, report, sprint !== null));
    return sprint;
  } catch (err) {
    console.warn(`Jira sprint ${projectKey}: lookup failed, using the race setup commitment`, err);
    return null;
  }
}

// ---------- Writes (race engineer actions). Always as the user, so Jira applies
// their permissions and shows the change under their name. ----------

/** Adds one label, keeping the others. Adding a label the issue already has is a no-op. */
export async function addIssueLabel(issueKey: string, label: string): Promise<void> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ update: { labels: [{ add: label }] } }),
  });
  if (!res.ok) throw await toJiraError(res);
}

/** Posts a comment; `body` is Atlassian Document Format (required by the v3 API). */
export async function addIssueComment(issueKey: string, body: AdfDoc): Promise<{ id: string | null }> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw await toJiraError(res);
  const created = (await res.json().catch(() => ({}))) as { id?: unknown };
  return { id: typeof created.id === 'string' ? created.id : null };
}

// ---------- Sprints (Jira Software agile API, needs the *:jira-software scopes) ----------

/** Boards checked per project. A project rarely has more than one or two. */
const MAX_BOARDS = 5;

async function getJson(path: ReturnType<typeof route>): Promise<unknown> {
  const res = await api.asUser().requestJira(path, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw await toJiraError(res);
  return res.json();
}

/**
 * The project's next sprint (not started yet), read as the user so they only
 * see boards and sprints they can view. Null when the project has no scrum
 * board or no future sprint.
 */
export async function fetchNextSprint(projectKey: string): Promise<FutureSprint | null> {
  // No type filter on the request: team-managed boards are "simple", not "scrum".
  const boards = toSprintBoardIds(
    await getJson(route`/rest/agile/1.0/board?projectKeyOrId=${projectKey}&maxResults=${MAX_BOARDS}`),
  );
  const pages: unknown[] = [];
  let noSprints = 0;
  for (const boardId of boards) {
    try {
      pages.push(await getJson(route`/rest/agile/1.0/board/${boardId}/sprint?state=future&maxResults=50`));
    } catch (err) {
      // A board with sprints switched off answers 400; that just means "no sprints here".
      if (!(err instanceof JiraRequestError) || err.status !== 400) throw err;
      noSprints++;
    }
  }
  const future = toFutureSprints(pages);
  console.log(
    `Jira next sprint ${projectKey}: boards=${boards.length} withoutSprints=${noSprints} futureSprints=${future.length}`,
  );
  return pickNextSprint(future);
}

/** Moves one issue into a sprint (open or future only, per the API). Jira answers 204. */
export async function moveIssueToSprint(sprintId: number, issueKey: string): Promise<void> {
  const res = await api.asUser().requestJira(route`/rest/agile/1.0/sprint/${sprintId}/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ issues: [issueKey] }),
  });
  if (!res.ok) throw await toJiraError(res);
}

/** Moves several issues into one sprint, in batches the agile API accepts. */
export async function moveIssuesToSprint(sprintId: number, issueKeys: string[]): Promise<void> {
  for (let i = 0; i < issueKeys.length; i += SPRINT_MOVE_BATCH) {
    const res = await api.asUser().requestJira(route`/rest/agile/1.0/sprint/${sprintId}/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ issues: issueKeys.slice(i, i + SPRINT_MOVE_BATCH) }),
    });
    if (!res.ok) throw await toJiraError(res);
  }
}
