/**
 * Typed failures that cross the resolver boundary. Forge's invoke() only
 * carries plain JSON, so resolvers return a Result instead of throwing,
 * and the UI picks its copy from the code.
 */

export type FailureCode =
  | 'permission_denied'
  | 'not_found'
  | 'rate_limited'
  | 'jira_unavailable'
  | 'invalid_input'
  | 'unknown';

export interface Failure {
  code: FailureCode;
  message: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; failure: Failure };

export function failureCodeFromStatus(status: number): FailureCode {
  if (status === 401 || status === 403) return 'permission_denied';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'jira_unavailable';
  return 'unknown';
}

export const FAILURE_COPY: Record<FailureCode, { title: string; hint: string; retry: boolean }> = {
  // Jira returns the same 400 for a project that doesn't exist and one you can't
  // browse, so the copy must not claim to know which it is.
  permission_denied: {
    title: 'Track unavailable',
    hint: "Project not found, or you don't have access to it.",
    retry: true,
  },
  not_found: {
    title: 'Track not found',
    hint: "This project couldn't be found. It may have been renamed, archived or deleted.",
    retry: false,
  },
  rate_limited: {
    title: 'Red flag · rate limited',
    hint: 'Jira asked us to slow down. Wait a few seconds and retry.',
    retry: true,
  },
  jira_unavailable: {
    title: 'Red flag · Jira unavailable',
    hint: "Jira didn't respond properly. This is usually temporary, so retry in a moment.",
    retry: true,
  },
  invalid_input: {
    title: 'Invalid request',
    hint: 'Something in the request was rejected. Check the race setup and try again.',
    retry: false,
  },
  unknown: {
    title: 'Telemetry lost',
    hint: 'Something unexpected went wrong loading the race. Retry, and if it keeps happening, check the app logs.',
    retry: true,
  },
};

const CODES = new Set<string>(Object.keys(FAILURE_COPY));
export const isFailureCode = (v: unknown): v is FailureCode => typeof v === 'string' && CODES.has(v);
