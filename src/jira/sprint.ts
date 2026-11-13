import type { ActiveSprint } from '../domain/qualifying';

/**
 * Raw Jira sprint data -> the domain's ActiveSprint. Pure and tolerant, like
 * mapping.ts. Sprints are read through ordinary issue search (the Sprint custom
 * field plus `sprint in openSprints()`), so no Jira Software scopes are needed.
 */

/** The Sprint field's custom type, the same on every Jira Cloud site; its id is not. */
export const SPRINT_FIELD_TYPE = 'com.pyxis.greenhopper.jira:gh-sprint';

export interface RawField {
  id?: string | null;
  name?: string | null;
  custom?: boolean | null;
  schema?: { custom?: string | null } | null;
}

/** Field id of the Sprint field (e.g. customfield_10020), or null if the site has none. */
export function findSprintFieldId(fields: unknown): string | null {
  if (!Array.isArray(fields)) return null;
  const list = fields as RawField[];
  const byType = list.find((f) => f?.schema?.custom === SPRINT_FIELD_TYPE && f.id);
  if (byType) return byType.id!;
  // Fallback for payloads without a schema: a custom field literally called "Sprint".
  const byName = list.find((f) => f?.custom && f.name?.trim().toLowerCase() === 'sprint' && f.id);
  return byName?.id ?? null;
}

interface RawSprint {
  id?: number | string | null;
  name?: string | null;
  state?: string | null;
  endDate?: string | null;
}

export interface RawSprintIssue {
  key?: string;
  fields?: Record<string, unknown> | null;
}

/** What the sprint lookup had to skip. Counts only, safe for forge logs. */
export interface SprintReport {
  issues: number;
  activeSprints: number;
  noSprintValue: number;
  sprintWithoutEndDate: number;
}

const DONE = 'done';

function sprintsOf(issue: RawSprintIssue, fieldId: string): RawSprint[] {
  const value = issue.fields?.[fieldId];
  if (!Array.isArray(value)) return [];
  return value.filter((s): s is RawSprint => !!s && typeof s === 'object');
}

function statusCategoryOf(issue: RawSprintIssue): string | null {
  const status = issue.fields?.status as { statusCategory?: { key?: string | null } | null } | null | undefined;
  return status?.statusCategory?.key ?? null;
}

/**
 * Picks the project's active sprint from issues returned by `sprint in openSprints()`.
 * A project with several boards can have several active sprints; the one holding
 * the most of this project's work wins, then the one ending soonest.
 */
export function toActiveSprint(
  issues: RawSprintIssue[],
  fieldId: string,
  report: SprintReport = { issues: 0, activeSprints: 0, noSprintValue: 0, sprintWithoutEndDate: 0 },
): ActiveSprint | null {
  const byId = new Map<string, ActiveSprint & { endMs: number }>();
  for (const issue of issues) {
    report.issues++;
    const active = sprintsOf(issue, fieldId).filter((s) => s.state?.toLowerCase() === 'active');
    if (active.length === 0) {
      report.noSprintValue++;
      continue;
    }
    const done = statusCategoryOf(issue) === DONE;
    for (const s of active) {
      const endMs = s.endDate ? Date.parse(s.endDate) : Number.NaN;
      if (!Number.isFinite(endMs)) {
        report.sprintWithoutEndDate++;
        continue;
      }
      const id = String(s.id ?? s.name ?? '');
      const entry = byId.get(id) ?? { name: s.name?.trim() || 'Active sprint', endDate: s.endDate!, endMs, total: 0, done: 0 };
      entry.total++;
      if (done) entry.done++;
      byId.set(id, entry);
    }
  }
  report.activeSprints = byId.size;
  const best = [...byId.values()].sort((a, b) => b.total - a.total || a.endMs - b.endMs)[0];
  if (!best) return null;
  const { endMs: _endMs, ...sprint } = best;
  return sprint;
}

export function describeSprintReport(projectKey: string, r: SprintReport, found: boolean): string {
  const flags = (['noSprintValue', 'sprintWithoutEndDate'] as const).filter((k) => r[k] > 0).map((k) => `${k}=${r[k]}`);
  return `Jira sprint ${projectKey}: issues=${r.issues} activeSprints=${r.activeSprints} found=${found}${flags.length ? ' ' + flags.join(' ') : ''}`;
}
