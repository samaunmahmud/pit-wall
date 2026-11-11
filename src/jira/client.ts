import { DEFAULT_BLOCKED_RULES, type BlockedRules } from '../domain/blocked';
import api, { route } from '@forge/api';
import { failureCodeFromStatus, type FailureCode } from '../domain/failure';
import type { Epic, WorkItem } from '../domain/types';
import { describeReport, emptyReport, toEpic, toWorkItem, type RawIssue } from './mapping';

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

async function searchJql(jql: string, as: Requester, expandChangelog = false): Promise<RawIssue[]> {
  const out: RawIssue[] = [];
  let nextPageToken: string | undefined;
  const client = as === 'app' ? api.asApp() : api.asUser();
  do {
    const res = await client.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql,
        fields: FIELDS,
        maxResults: 100,
        nextPageToken,
        ...(expandChangelog ? { expand: 'changelog' } : {}),
      }),
    });
    if (!res.ok) throw await toJiraError(res);
    const body = (await res.json()) as { issues?: RawIssue[]; nextPageToken?: string; isLast?: boolean };
    out.push(...(body.issues ?? []));
    nextPageToken = body.isLast ? undefined : body.nextPageToken;
  } while (nextPageToken);
  return out;
}

export async function fetchEpics(projectKey: string, as: Requester = 'user'): Promise<Epic[]> {
  const raw = await searchJql(`project = "${projectKey}" AND issuetype = Epic ORDER BY created ASC`, as);
  return raw.map(toEpic);
}

export async function fetchWorkItems(
  projectKey: string,
  as: Requester = 'user',
  rules: BlockedRules = DEFAULT_BLOCKED_RULES,
): Promise<WorkItem[]> {
  const raw = await searchJql(`project = "${projectKey}" AND issuetype != Epic ORDER BY created ASC`, as, true);
  const report = emptyReport();
  const now = new Date();
  const items = raw.map((r) => toWorkItem(r, report, now, rules));
  // Counts only, never issue content or people, so it is safe in forge logs.
  console.log(describeReport(projectKey, report));
  return items;
}
