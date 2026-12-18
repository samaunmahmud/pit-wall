import { DEFAULT_BLOCKED_RULES, changelogLabels, labelsAreBlocked, statusIsBlocked, type BlockedRules } from '../domain/blocked';
import type { Epic, StatusCategory, WorkItem } from '../domain/types';

/**
 * Raw Jira issue JSON -> domain types. Pure (no Forge imports) so it is tested
 * against payload shapes we have seen or expect, and tolerant: a field Jira
 * leaves out degrades one value, never the whole race.
 */

export interface RawIssue {
  id?: string;
  key: string;
  fields?: {
    summary?: string | null;
    status?: { name?: string | null; statusCategory?: { key?: string | null } | null } | null;
    issuetype?: { name?: string | null; hierarchyLevel?: number } | null;
    parent?: { key?: string | null; fields?: { issuetype?: { name?: string | null } | null } } | null;
    created?: string | null;
    resolutiondate?: string | null;
    assignee?: { accountId?: string | null } | null;
    labels?: string[] | null;
  } | null;
  changelog?: {
    histories?: Array<{
      created: string;
      items?: Array<{ field: string; toString: string | null; fromString: string | null }>;
    }>;
  };
}

/** What the mapper had to guess at in one load. Counts only: no names, ids or summaries. */
export interface MappingReport {
  issues: number;
  noParent: number;
  unknownStatusCategory: number;
  missingCreated: number;
  doneWithoutResolutionDate: number;
  blocked: number;
  reopened: number;
  noChangelog: number;
  /** Issues with an assignee id: proves assignees arrive with read:jira-work alone. */
  assigned: number;
}

export const emptyReport = (): MappingReport => ({
  issues: 0,
  noParent: 0,
  unknownStatusCategory: 0,
  missingCreated: 0,
  doneWithoutResolutionDate: 0,
  blocked: 0,
  reopened: 0,
  noChangelog: 0,
  assigned: 0,
});

const DONE_NAME = /done|closed|resolved/i;

/** Jira's fixed status-category keys: new, indeterminate, done (and "undefined" for none). */
export function toCategory(key: string | null | undefined): StatusCategory | null {
  if (key === 'done') return 'done';
  if (key === 'indeterminate') return 'in_progress';
  if (key === 'new') return 'todo';
  return null;
}

function histories(raw: RawIssue) {
  return raw.changelog?.histories ?? [];
}

function labelsOf(raw: RawIssue): string[] {
  return Array.isArray(raw.fields?.labels) ? raw.fields!.labels! : [];
}

/** Blocked = a status or label matching the project's race-setup rules. */
export function isBlocked(raw: RawIssue, rules: BlockedRules = DEFAULT_BLOCKED_RULES): boolean {
  return statusIsBlocked(rules, raw.fields?.status?.name) || labelsAreBlocked(rules, labelsOf(raw));
}

export function blockedSince(raw: RawIssue, fallback: string, rules: BlockedRules = DEFAULT_BLOCKED_RULES): string | null {
  if (!isBlocked(raw, rules)) return null;
  // Most recent change that moved it into a blocked status or added a blocked label.
  const hits = histories(raw)
    .filter((h) =>
      (h.items ?? []).some(
        (it) =>
          (it.field === 'status' && statusIsBlocked(rules, it.toString)) ||
          (it.field === 'labels' &&
            labelsAreBlocked(rules, changelogLabels(it.toString)) &&
            !labelsAreBlocked(rules, changelogLabels(it.fromString))),
      ),
    )
    .map((h) => h.created)
    .sort();
  return hits.at(-1) ?? fallback;
}

export function reopenCount(raw: RawIssue): number {
  return histories(raw).filter((h) =>
    (h.items ?? []).some(
      (it) => it.field === 'status' && DONE_NAME.test(it.fromString ?? '') && !DONE_NAME.test(it.toString ?? ''),
    ),
  ).length;
}

/** Last time the issue moved into a done-named status, for done issues Jira gave no resolution date. */
function doneTransitionDate(raw: RawIssue): string | null {
  const hits = histories(raw)
    .filter((h) => (h.items ?? []).some((it) => it.field === 'status' && DONE_NAME.test(it.toString ?? '')))
    .map((h) => h.created)
    .sort();
  return hits.at(-1) ?? null;
}

export function toEpic(raw: RawIssue): Epic {
  return { key: raw.key, summary: raw.fields?.summary?.trim() || raw.key, ...(raw.id ? { id: String(raw.id) } : {}) };
}

/**
 * Maps one issue and records anything it had to guess in `report`.
 * `now` stands in for a missing created date so age maths stays finite.
 */
export function toWorkItem(
  raw: RawIssue,
  report: MappingReport,
  now: Date = new Date(),
  rules: BlockedRules = DEFAULT_BLOCKED_RULES,
): WorkItem {
  const f = raw.fields ?? {};
  report.issues++;

  const created = f.created ?? null;
  if (!created) report.missingCreated++;
  const createdIso = created ?? now.toISOString();

  let category = toCategory(f.status?.statusCategory?.key);
  if (!category) {
    report.unknownStatusCategory++;
    category = DONE_NAME.test(f.status?.name ?? '') ? 'done' : 'todo';
  }

  // Team-managed and company-managed projects both expose the epic as `parent` now.
  const epicKey = f.parent?.key ?? null;
  if (!epicKey) report.noParent++;

  let resolved = f.resolutiondate ?? null;
  if (category === 'done' && !resolved) {
    // Workflows without a resolution step leave this empty; without it the item
    // would never count toward throughput, so fall back to the done transition.
    report.doneWithoutResolutionDate++;
    resolved = doneTransitionDate(raw);
  }
  if (category !== 'done') resolved = null;

  if (!raw.changelog) report.noChangelog++;
  const blocked = blockedSince(raw, createdIso, rules);
  if (blocked) report.blocked++;
  const reopens = reopenCount(raw);
  if (reopens > 0) report.reopened++;
  if (f.assignee?.accountId) report.assigned++;

  return {
    key: raw.key,
    summary: f.summary?.trim() || raw.key,
    epicKey,
    statusCategory: category,
    statusName: f.status?.name ?? 'Unknown',
    created: createdIso,
    resolved,
    blockedSince: blocked,
    reopenCount: reopens,
    assigneeId: f.assignee?.accountId ?? null,
  };
}

/** One log line per load. Zero counts are left out so real problems stand out. */
export function describeReport(projectKey: string, r: MappingReport): string {
  const flags = (Object.entries(r) as Array<[keyof MappingReport, number]>)
    .filter(([k, v]) => k !== 'issues' && v > 0)
    .map(([k, v]) => `${k}=${v}`);
  return `Jira mapping ${projectKey}: issues=${r.issues}${flags.length ? ' ' + flags.join(' ') : ''}`;
}
