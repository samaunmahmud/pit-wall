/**
 * Which projects the daily snapshot visits. Pure so the "add once" rule is
 * tested without storage; the KVS adapter only reads and writes the list.
 */

/** Jira project keys: a letter, then letters, digits or underscores. */
const PROJECT_KEY = /^[A-Z][A-Z0-9_]*$/;

export function isProjectKey(value: unknown): value is string {
  return typeof value === 'string' && PROJECT_KEY.test(value);
}

/**
 * Returns the list with `projectKey` added, or `null` when nothing needs
 * writing (already tracked, or not a valid key). Stored junk such as
 * duplicates or non-strings is dropped whenever the list is rewritten.
 */
export function withTrackedProject(stored: unknown, projectKey: string): string[] | null {
  if (!isProjectKey(projectKey)) return null;
  const tracked = Array.isArray(stored) ? stored.filter(isProjectKey) : [];
  if (tracked.includes(projectKey)) return null;
  return [...new Set(tracked), projectKey];
}
