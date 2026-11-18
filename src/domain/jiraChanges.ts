/**
 * Changes the race engineer can make in Jira, and the confirmation handshake
 * around them. Pure: the Rovo actions build a plan here, show it, and only
 * write once the caller echoes the plan's confirmation code.
 *
 * The code is a fingerprint of the exact change (kind, issue, content). It is
 * not a secret and not an authorisation check (Jira's own permissions do that,
 * because writes run as the user). It makes the preview step impossible to
 * skip, and stops the content changing between preview and write.
 */

export type ChangeKind = 'flag_blocked' | 'comment' | 'move_to_sprint';

export interface PlannedChange {
  kind: ChangeKind;
  issueKey: string;
  /** flag_blocked: the label added. */
  label?: string;
  /** comment: the comment text, as posted. */
  text?: string;
  /** move_to_sprint: the target sprint. */
  sprintId?: number;
  sprintName?: string;
  /** One plain sentence describing the change, for the user to confirm. */
  summary: string;
  confirmationCode: string;
}

export type PlanResult = { ok: true; change: PlannedChange } | { ok: false; reason: string };

export const COMMENT_MAX_LENGTH = 2000;

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,9}-[1-9][0-9]*$/;

/** " pit-12 " -> "PIT-12"; null when it isn't a Jira issue key. */
export function normalizeIssueKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toUpperCase();
  return ISSUE_KEY.test(key) ? key : null;
}

/** "PIT-12" -> "PIT". Assumes a key that passed normalizeIssueKey. */
export const projectKeyOf = (issueKey: string): string => issueKey.slice(0, issueKey.lastIndexOf('-'));

/** FNV-1a, 32-bit, as 8 hex chars. Stable across runs and runtimes. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const codeFor = (parts: string[]): string => fingerprint(parts.join('\u0000'));

/**
 * Flag an issue as blocked by adding the first label in the project's blocked
 * rules, so the pit wall counts it as blocked on the next load.
 */
export function planFlagBlocked(rawIssueKey: unknown, blockedLabels: string[]): PlanResult {
  const issueKey = normalizeIssueKey(rawIssueKey);
  if (!issueKey) return { ok: false, reason: 'That is not a Jira issue key (expected something like PIT-12).' };
  const label = blockedLabels.find((l) => l.trim() !== '')?.trim();
  if (!label) {
    return {
      ok: false,
      reason: 'This project has no blocked label set, so there is nothing to add. Add one in Pit Wall race setup.',
    };
  }
  return {
    ok: true,
    change: {
      kind: 'flag_blocked',
      issueKey,
      label,
      summary: `Add the label "${label}" to ${issueKey}, so it counts as blocked.`,
      confirmationCode: codeFor(['flag_blocked', issueKey, label]),
    },
  };
}

/** Line endings normalised, trailing spaces and blank runs trimmed. */
export function cleanCommentText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function planComment(rawIssueKey: unknown, rawText: unknown): PlanResult {
  const issueKey = normalizeIssueKey(rawIssueKey);
  if (!issueKey) return { ok: false, reason: 'That is not a Jira issue key (expected something like PIT-12).' };
  const text = cleanCommentText(rawText);
  if (!text) return { ok: false, reason: 'The comment is empty.' };
  if (text.length > COMMENT_MAX_LENGTH) {
    return { ok: false, reason: `The comment is too long (${text.length} characters, limit ${COMMENT_MAX_LENGTH}).` };
  }
  return {
    ok: true,
    change: {
      kind: 'comment',
      issueKey,
      text,
      summary: `Post this comment on ${issueKey} under your name.`,
      confirmationCode: codeFor(['comment', issueKey, text]),
    },
  };
}

/** A sprint that hasn't started yet, as listed on a board. */
export interface FutureSprint {
  id: number;
  name: string;
  /** Often unset until someone plans the sprint. */
  startDate: string | null;
}

/**
 * The next sprint: the earliest planned start date wins; sprints with no start
 * date come after those, in the order the board lists them (its backlog order).
 */
export function pickNextSprint(sprints: FutureSprint[]): FutureSprint | null {
  const startOf = (s: FutureSprint) => {
    const ms = s.startDate ? Date.parse(s.startDate) : Number.NaN;
    return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
  };
  // Array.sort is stable, so equal (or missing) start dates keep board order.
  return [...sprints].sort((a, b) => startOf(a) - startOf(b))[0] ?? null;
}

/** Move one issue into the next sprint. `next` is null when the project has none. */
export function planMoveToNextSprint(rawIssueKey: unknown, next: FutureSprint | null): PlanResult {
  const issueKey = normalizeIssueKey(rawIssueKey);
  if (!issueKey) return { ok: false, reason: 'That is not a Jira issue key (expected something like PIT-12).' };
  if (!next) {
    return {
      ok: false,
      reason: 'This project has no upcoming sprint to move it into. Create one in the board backlog first.',
    };
  }
  return {
    ok: true,
    change: {
      kind: 'move_to_sprint',
      issueKey,
      sprintId: next.id,
      sprintName: next.name,
      summary: `Move ${issueKey} into the next sprint, "${next.name}".`,
      // Includes the sprint id, so a different next sprint needs a new confirmation.
      confirmationCode: codeFor(['move_to_sprint', issueKey, String(next.id)]),
    },
  };
}

/** True only when the caller echoed this exact plan's code. */
export function isConfirmed(change: PlannedChange, rawCode: unknown): boolean {
  return typeof rawCode === 'string' && rawCode.trim().toLowerCase() === change.confirmationCode;
}

// ---------- Atlassian Document Format (Jira v3 comment bodies) ----------

interface AdfText { type: 'text'; text: string }
interface AdfHardBreak { type: 'hardBreak' }
interface AdfParagraph { type: 'paragraph'; content: (AdfText | AdfHardBreak)[] }
export interface AdfDoc { type: 'doc'; version: 1; content: AdfParagraph[] }

/** Blank lines split paragraphs; single newlines become hard breaks. Plain text only. */
export function toAdf(text: string): AdfDoc {
  const paragraphs = text.split(/\n\n/).map((block): AdfParagraph => {
    const content: (AdfText | AdfHardBreak)[] = [];
    block.split('\n').forEach((line, i) => {
      if (i > 0) content.push({ type: 'hardBreak' });
      if (line) content.push({ type: 'text', text: line });
    });
    return { type: 'paragraph', content };
  });
  return { type: 'doc', version: 1, content: paragraphs };
}
