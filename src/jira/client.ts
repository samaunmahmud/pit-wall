import api, { route } from '@forge/api';
import type { Epic, StatusCategory, WorkItem } from '../domain/types';

/**
 * Thin Jira REST layer. Everything Jira-shaped is converted to domain types here,
 * so the rest of the app never touches raw API payloads.
 *
 * Uses the enhanced search endpoint (POST /rest/api/3/search/jql) with
 * nextPageToken pagination.
 */

type Requester = 'app' | 'user';

const FIELDS = ['summary', 'status', 'issuetype', 'parent', 'created', 'resolutiondate', 'assignee', 'labels'];

interface RawIssue {
  key: string;
  fields: {
    summary: string;
    status: { name: string; statusCategory: { key: string } };
    issuetype: { name: string; hierarchyLevel?: number };
    parent?: { key: string; fields?: { issuetype?: { name: string } } };
    created: string;
    resolutiondate: string | null;
    assignee: { accountId: string } | null;
    labels: string[];
  };
  changelog?: { histories: Array<{ created: string; items: Array<{ field: string; toString: string | null; fromString: string | null }> }> };
}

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
    if (!res.ok) throw new Error(`Jira search failed (${res.status}): ${await res.text()}`);
    const body = (await res.json()) as { issues: RawIssue[]; nextPageToken?: string; isLast?: boolean };
    out.push(...body.issues);
    nextPageToken = body.isLast ? undefined : body.nextPageToken;
  } while (nextPageToken);
  return out;
}

function toCategory(key: string): StatusCategory {
  if (key === 'done') return 'done';
  if (key === 'indeterminate') return 'in_progress';
  return 'todo';
}

/** Blocked detection is configurable later; for now: status name or a "blocked" label. */
function isBlocked(raw: RawIssue): boolean {
  return /block/i.test(raw.fields.status.name) || raw.fields.labels.some((l) => l.toLowerCase() === 'blocked');
}

function blockedSince(raw: RawIssue): string | null {
  if (!isBlocked(raw)) return null;
  const histories = raw.changelog?.histories ?? [];
  // Most recent change that moved it into a blocked status or added the label.
  const hits = histories
    .filter((h) => h.items.some((it) => (it.field === 'status' && /block/i.test(it.toString ?? '')) || (it.field === 'labels' && /blocked/i.test(it.toString ?? ''))))
    .map((h) => h.created)
    .sort();
  return hits.at(-1) ?? raw.fields.created;
}

function reopenCount(raw: RawIssue): number {
  const histories = raw.changelog?.histories ?? [];
  return histories.filter((h) => h.items.some((it) => it.field === 'status' && /done|closed|resolved/i.test(it.fromString ?? '') && !/done|closed|resolved/i.test(it.toString ?? ''))).length;
}

export async function fetchEpics(projectKey: string, as: Requester = 'user'): Promise<Epic[]> {
  const raw = await searchJql(`project = "${projectKey}" AND issuetype = Epic ORDER BY created ASC`, as);
  return raw.map((r) => ({ key: r.key, summary: r.fields.summary }));
}

export async function fetchWorkItems(projectKey: string, as: Requester = 'user'): Promise<WorkItem[]> {
  const raw = await searchJql(`project = "${projectKey}" AND issuetype != Epic ORDER BY created ASC`, as, true);
  return raw.map((r) => ({
    key: r.key,
    summary: r.fields.summary,
    epicKey: r.fields.parent?.key ?? null,
    statusCategory: toCategory(r.fields.status.statusCategory.key),
    statusName: r.fields.status.name,
    created: r.fields.created,
    resolved: r.fields.resolutiondate,
    blockedSince: blockedSince(r),
    reopenCount: reopenCount(r),
    assigneeId: r.fields.assignee?.accountId ?? null,
  }));
}
