import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BLOCKED_RULES,
  changelogLabels,
  cleanTerms,
  formatTerms,
  labelsAreBlocked,
  parseTerms,
  statusIsBlocked,
} from '../src/domain/blocked';

describe('blocked terms', () => {
  it('parses comma lists, trimming blanks and case-insensitive repeats', () => {
    expect(parseTerms(' Blocked, On hold,,blocked , ')).toEqual(['Blocked', 'On hold']);
    expect(formatTerms(['Blocked', 'On hold'])).toBe('Blocked, On hold');
    expect(parseTerms('')).toEqual([]);
  });

  it('cleans untrusted input', () => {
    expect(cleanTerms(['a', 3, null, ' a ', 'b'])).toEqual(['a', 'b']);
    expect(cleanTerms('a,b')).toEqual([]);
  });
});

describe('statusIsBlocked', () => {
  const rules = { statuses: ['Blocked', 'On hold'], labels: [] };
  it('matches status names containing a term, ignoring case', () => {
    expect(statusIsBlocked(rules, 'BLOCKED')).toBe(true);
    expect(statusIsBlocked(rules, 'Blocked by vendor')).toBe(true);
    expect(statusIsBlocked(rules, 'on hold')).toBe(true);
    expect(statusIsBlocked(rules, 'In Progress')).toBe(false);
  });
  it('never matches a missing status or an empty rule list', () => {
    expect(statusIsBlocked(rules, null)).toBe(false);
    expect(statusIsBlocked(rules, '')).toBe(false);
    expect(statusIsBlocked({ statuses: [], labels: [] }, 'Blocked')).toBe(false);
  });
});

describe('labelsAreBlocked', () => {
  it('matches whole labels, ignoring case', () => {
    expect(labelsAreBlocked(DEFAULT_BLOCKED_RULES, ['frontend', 'Blocked'])).toBe(true);
    expect(labelsAreBlocked(DEFAULT_BLOCKED_RULES, ['unblocked'])).toBe(false);
    expect(labelsAreBlocked({ statuses: [], labels: ['waiting-on-vendor'] }, ['waiting-on-vendor'])).toBe(true);
  });
  it('reads the space-separated label list Jira puts in changelogs', () => {
    expect(changelogLabels('frontend blocked')).toEqual(['frontend', 'blocked']);
    expect(changelogLabels(null)).toEqual([]);
  });
});
