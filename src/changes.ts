import { buildDemoData, DEMO_NOTE, isDemoIssueKey } from './domain/demoRace';
import {
  isConfirmed,
  normalizeIssueKey,
  planBoxEpic,
  projectKeyOf,
  undoGroups,
  type PlanResult,
  type SprintMove,
} from './domain/jiraChanges';
import { fetchEpicSprintWork, fetchNextSprint, moveIssuesToSprint } from './jira/client';
import { isDemo } from './raceService';

/**
 * Changes to Jira made from the pit wall or by the race engineer, behind one
 * handshake: the first call previews, the write needs the preview's code. In
 * demo mode (or for a DEMO-* key) the handshake runs the same way, but nothing
 * is ever written: the confirming call answers "demo mode, nothing changed".
 */

export const DEMO_NOTHING_CHANGED = 'Demo mode: nothing was changed in Jira.';

export const CONFIRM_INSTRUCTION =
  'Nothing has changed yet. Show the user the summary (and the comment text, if any). ' +
  'If the user asked for this change, call the write action named in confirmWith with the same inputs plus this confirmationCode: ' +
  'Rovo then asks the user to confirm, and that is the only confirmation. If they only asked what would happen, stop here.';

export interface ChangePreview {
  issueKey: string;
  summary: string;
  label?: string;
  comment?: string;
  sprint?: string;
  /** box_epic: how many items move. */
  items?: number;
}

export type ChangeOutcome =
  | { status: 'invalid'; reason: string }
  | ({ status: 'needs_confirmation'; confirmationCode: string; instruction: string; demo?: true } & ChangePreview)
  | ({ status: 'done'; undo?: SprintMove[] } & ChangePreview)
  | ({ status: 'demo'; note: string } & ChangePreview);

/** True when a change to this issue must stay a preview: a demo key, or its project is in demo mode. */
export async function isDemoTarget(issueKey: string | null): Promise<boolean> {
  if (!issueKey) return false;
  return isDemoIssueKey(issueKey) || isDemo(projectKeyOf(issueKey));
}

export async function confirmThenWrite(
  plan: PlanResult,
  code: unknown,
  write: () => Promise<void>,
  demo = false,
): Promise<ChangeOutcome> {
  if (!plan.ok) return { status: 'invalid', reason: plan.reason };
  const { change } = plan;
  const preview: ChangePreview = {
    issueKey: change.issueKey,
    summary: change.summary,
    ...(change.label ? { label: change.label } : {}),
    ...(change.text ? { comment: change.text } : {}),
    ...(change.sprintName ? { sprint: change.sprintName } : {}),
    ...(change.moves ? { items: change.moves.length } : {}),
  };
  if (!isConfirmed(change, code)) {
    const stale = typeof code === 'string' && code.trim() !== '';
    return {
      status: 'needs_confirmation',
      ...preview,
      confirmationCode: change.confirmationCode,
      instruction: stale
        ? `The change differs from the one previewed, so it needs a new confirmation. ${CONFIRM_INSTRUCTION}`
        : CONFIRM_INSTRUCTION,
      ...(demo ? { demo: true as const } : {}),
    };
  }
  if (demo) {
    console.log(`Demo ${change.kind} ${change.issueKey}: preview only, nothing written`);
    return { status: 'demo', ...preview, note: `${DEMO_NOTHING_CHANGED} ${DEMO_NOTE}` };
  }
  await write();
  // Kind and key only: no comment text or people in the logs.
  console.log(`Write ${change.kind} ${change.issueKey}: done`);
  return { status: 'done', ...preview, ...(change.moves ? { undo: change.moves } : {}) };
}

/** The demo epic's open items, as if they sat in the demo's current sprint. */
function demoMoves(epicKey: string): SprintMove[] {
  return buildDemoData()
    .items.filter((i) => i.epicKey === epicKey && i.statusCategory !== 'done')
    .map((i) => ({ issueKey: i.key, fromSprintId: 4 }));
}

/**
 * Box an epic: its open items in the current sprint move to the next sprint.
 * Preview first; the write needs the preview's code (see confirmThenWrite).
 */
export async function boxEpic(rawEpicKey: unknown, code: unknown): Promise<ChangeOutcome> {
  const epicKey = normalizeIssueKey(rawEpicKey);
  if (await isDemoTarget(epicKey)) {
    const moves = isDemoIssueKey(epicKey) ? demoMoves(epicKey!) : [];
    const plan = planBoxEpic(epicKey, moves, { id: 5, name: 'Demo sprint 5', startDate: null });
    return confirmThenWrite(plan, code, async () => {}, true);
  }
  if (!epicKey) return confirmThenWrite(planBoxEpic(rawEpicKey, [], null), code, async () => {});
  // Looked up again on the confirming call: if the items or next sprint changed, the code won't match.
  const [moves, next] = await Promise.all([fetchEpicSprintWork(epicKey), fetchNextSprint(projectKeyOf(epicKey))]);
  const plan = planBoxEpic(epicKey, moves, next);
  return confirmThenWrite(plan, code, async () => {
    if (plan.ok) await moveIssuesToSprint(plan.change.sprintId!, plan.change.moves!.map((m) => m.issueKey));
  });
}

/** Undo a box: put the same items back into the sprints they came from. Never in demo mode. */
export async function undoBox(rawMoves: unknown): Promise<{ status: 'done' | 'demo'; items: number }> {
  const groups = undoGroups(Array.isArray(rawMoves) ? (rawMoves as SprintMove[]) : []);
  const items = groups.reduce((n, g) => n + g.issueKeys.length, 0);
  const first = groups[0]?.issueKeys[0] ?? null;
  if (await isDemoTarget(first)) return { status: 'demo', items };
  for (const g of groups) await moveIssuesToSprint(g.sprintId, g.issueKeys);
  console.log(`Undo box: ${items} items moved back`);
  return { status: 'done', items };
}
