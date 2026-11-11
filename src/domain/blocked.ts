/**
 * What counts as "blocked" in a project. Teams name it differently ("Blocked",
 * "Impeded", "On hold", a "waiting-on-vendor" label), so it is part of the race
 * setup. Pure: the Jira mapper, the resolver and the settings form share it.
 */

export interface BlockedRules {
  /** A status counts as blocked if its name contains any of these, ignoring case. */
  statuses: string[];
  /** An issue with any of these labels counts as blocked (exact, ignoring case). */
  labels: string[];
}

export const DEFAULT_BLOCKED_RULES: Readonly<BlockedRules> = Object.freeze({
  statuses: ['Blocked'],
  labels: ['blocked'],
});

export const BLOCKED_TERMS_MAX = 10;
export const BLOCKED_TERM_MAX_LENGTH = 40;

const lower = (s: string) => s.trim().toLowerCase();

/** Trims, drops blanks and case-insensitive duplicates; keeps first spelling and order. */
export function cleanTerms(terms: unknown): string[] {
  if (!Array.isArray(terms)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of terms) {
    if (typeof t !== 'string') continue;
    const term = t.trim();
    if (!term || seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    out.push(term);
  }
  return out;
}

/** "Blocked, On hold" -> ["Blocked", "On hold"]. */
export const parseTerms = (text: string): string[] => cleanTerms(text.split(','));
export const formatTerms = (terms: string[]): string => terms.join(', ');

/** One message per invalid list; empty lists are allowed (nothing counts as blocked). */
export function validateBlockedRules(r: BlockedRules): { statuses?: string; labels?: string } {
  const errors: { statuses?: string; labels?: string } = {};
  const tooMany = `Up to ${BLOCKED_TERMS_MAX} entries.`;
  const tooLong = `Keep each entry under ${BLOCKED_TERM_MAX_LENGTH} characters.`;
  if (r.statuses.length > BLOCKED_TERMS_MAX) errors.statuses = tooMany;
  else if (r.statuses.some((s) => s.length > BLOCKED_TERM_MAX_LENGTH)) errors.statuses = tooLong;
  if (r.labels.length > BLOCKED_TERMS_MAX) errors.labels = tooMany;
  else if (r.labels.some((l) => l.length > BLOCKED_TERM_MAX_LENGTH)) errors.labels = tooLong;
  else if (r.labels.some((l) => /\s/.test(l))) errors.labels = "Jira labels can't contain spaces.";
  return errors;
}

export function statusIsBlocked(rules: BlockedRules, statusName: string | null | undefined): boolean {
  const name = lower(statusName ?? '');
  return name !== '' && rules.statuses.some((s) => name.includes(lower(s)));
}

export function labelsAreBlocked(rules: BlockedRules, labels: readonly string[]): boolean {
  const wanted = new Set(rules.labels.map(lower));
  return labels.some((l) => wanted.has(lower(l)));
}

/** Jira changelogs list an issue's labels space-separated in one string. */
export const changelogLabels = (value: string | null | undefined): string[] => (value ?? '').split(/\s+/).filter(Boolean);
