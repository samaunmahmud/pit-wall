import { plural } from './format';
import type { RadioCall } from './types';

/**
 * Organisational context from Teamwork Graph: work outside this project that an
 * epic is blocked by or linked to. Pure, so the wording is tested; the graph and
 * Jira calls live in graph/teamworkGraph.ts.
 */

export type LinkRelation = 'blocked_by' | 'linked';

/** One linked work item, already resolved to its key, project and status. */
export interface LinkedWork {
  key: string;
  projectKey: string;
  open: boolean;
  relation: LinkRelation;
}

/** What the wall shows for one epic. */
export interface EpicContext {
  epicKey: string;
  /** Open work in other projects that this epic is blocked by. */
  openBlockers: LinkedWork[];
  /** Everything linked, blockers included, deduplicated by key. */
  links: LinkedWork[];
  /** Short chip for the tower row, e.g. "Blocked by OPS" or "3 linked". */
  chip: string;
  /** One line for the garage, e.g. "Linked: 1 open blocker in OPS, 2 related items in OPS and WEB". */
  line: string;
}

/** The per-epic context the UI asks for. `available` false means Teamwork Graph was off or failed: show nothing. */
export interface RaceContext {
  available: boolean;
  epics: EpicContext[];
}

const projectsOf = (ws: LinkedWork[]) => [...new Set(ws.map((w) => w.projectKey))].sort();
const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * One epic's links as the wall words them. Links back into this epic's own
 * project still count as linked work, but only other projects' open work counts
 * as a blocker: that is the dependency the team can't fix on its own.
 * Returns null when there is nothing linked.
 */
export function summarizeEpicContext(projectKey: string, epicKey: string, raw: LinkedWork[]): EpicContext | null {
  const byKey = new Map<string, LinkedWork>();
  for (const w of raw) {
    if (w.key === epicKey) continue;
    const seen = byKey.get(w.key);
    // A work item that both blocks and links is a blocker.
    if (!seen || (seen.relation === 'linked' && w.relation === 'blocked_by')) byKey.set(w.key, w);
  }
  const links = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  if (links.length === 0) return null;

  const openBlockers = links.filter((w) => w.relation === 'blocked_by' && w.open && w.projectKey !== projectKey);
  const others = links.filter((w) => !openBlockers.includes(w));
  const parts: string[] = [];
  if (openBlockers.length) parts.push(`${plural(openBlockers.length, 'open blocker')} in ${listWords(projectsOf(openBlockers))}`);
  if (others.length) parts.push(`${plural(others.length, 'related item')} in ${listWords(projectsOf(others))}`);

  return {
    epicKey,
    openBlockers,
    links,
    chip: openBlockers.length ? `Blocked by ${projectsOf(openBlockers)[0]}${projectsOf(openBlockers).length > 1 ? ' +' : ''}` : `${links.length} linked`,
    line: `Linked: ${parts.join(', ')}.`,
  };
}

/** One radio call per epic held up by open work in another project; nothing for plain links. */
export function contextRadioCalls(context: RaceContext, names: Record<string, string>, now: Date): RadioCall[] {
  if (!context.available) return [];
  return context.epics
    .filter((e) => e.openBlockers.length > 0)
    .map((e) => ({
      id: `radio-context-${e.epicKey}`,
      priority: 'warning' as const,
      epicKey: e.epicKey,
      message: `${names[e.epicKey] ?? e.epicKey}: blocked by ${listWords(e.openBlockers.map((w) => w.key))} in ${listWords(projectsOf(e.openBlockers))}. Another team's work: talk to them early.`,
      createdAt: now.toISOString(),
    }));
}

/** The issue id at the end of a Jira work item ARI (ari:cloud:jira:{site}:issue/{id}), or null. */
export function issueIdFromAri(ari: string): string | null {
  const m = /^ari:cloud:jira:[^:]+:issue\/(\d+)$/.exec(ari);
  return m ? m[1]! : null;
}

export const issueAri = (cloudId: string, issueId: string) => `ari:cloud:jira:${cloudId}:issue/${issueId}`;
