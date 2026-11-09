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
  permission_denied: {
    title: 'NO ACCESS TO THE PIT LANE',
    hint: "You don't have permission to browse this project's issues. Ask a Jira admin for Browse Projects permission, then retry.",
    retry: true,
  },
  not_found: {
    title: 'TRACK NOT FOUND',
    hint: "This project couldn't be found. It may have been renamed, archived or deleted.",
    retry: false,
  },
  rate_limited: {
    title: 'RED FLAG · RATE LIMITED',
    hint: 'Jira asked us to slow down. Wait a few seconds and retry.',
    retry: true,
  },
  jira_unavailable: {
    title: 'RED FLAG · JIRA UNAVAILABLE',
    hint: "Jira didn't respond properly. This is usually temporary, so retry in a moment.",
    retry: true,
  },
  invalid_input: {
    title: 'INVALID REQUEST',
    hint: 'Something in the request was rejected. Check the race setup and try again.',
    retry: false,
  },
  unknown: {
    title: 'TELEMETRY LOST',
    hint: 'Something unexpected went wrong loading the race. Retry, and if it keeps happening, check the app logs.',
    retry: true,
  },
};

const CODES = new Set<string>(Object.keys(FAILURE_COPY));
export const isFailureCode = (v: unknown): v is FailureCode => typeof v === 'string' && CODES.has(v);
