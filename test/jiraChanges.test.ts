import { describe, expect, it } from 'vitest';
import {
  cleanCommentText,
  COMMENT_MAX_LENGTH,
  isConfirmed,
  normalizeIssueKey,
  planComment,
  planFlagBlocked,
  projectKeyOf,
  toAdf,
} from '../src/domain/jiraChanges';

describe('issue keys', () => {
  it('normalises case and whitespace', () => {
    expect(normalizeIssueKey(' pit-12 ')).toBe('PIT-12');
    expect(normalizeIssueKey('AB_2-7')).toBe('AB_2-7');
  });

  it('rejects anything that is not a key', () => {
    for (const bad of ['PIT', 'PIT-', 'PIT-0', '12-PIT', 'PIT 12', 'PIT-12; DROP', '', 12, null, undefined]) {
      expect(normalizeIssueKey(bad)).toBeNull();
    }
  });

  it('finds the project of a key', () => {
    expect(projectKeyOf('PIT-12')).toBe('PIT');
    expect(projectKeyOf('AB_2-7')).toBe('AB_2');
  });
});

describe('planFlagBlocked', () => {
  it('adds the first blocked label from the race setup', () => {
    const plan = planFlagBlocked('pit-3', ['waiting-on-vendor', 'blocked']);
    expect(plan.ok && plan.change).toMatchObject({ kind: 'flag_blocked', issueKey: 'PIT-3', label: 'waiting-on-vendor' });
  });

  it('explains when there is no label to add', () => {
    const plan = planFlagBlocked('PIT-3', []);
    expect(plan.ok).toBe(false);
    expect(!plan.ok && plan.reason).toMatch(/race setup/);
  });

  it('refuses a bad key', () => {
    expect(planFlagBlocked('nope', ['blocked']).ok).toBe(false);
  });
});

describe('planComment', () => {
  it('cleans the text before planning', () => {
    const plan = planComment('PIT-3', '  Waiting on the API team.  \r\n\r\n\r\n\r\nETA Friday.  ');
    expect(plan.ok && plan.change.text).toBe('Waiting on the API team.\n\nETA Friday.');
  });

  it('refuses empty and over-long comments', () => {
    expect(planComment('PIT-3', '   \n ').ok).toBe(false);
    expect(planComment('PIT-3', 42).ok).toBe(false);
    expect(planComment('PIT-3', 'x'.repeat(COMMENT_MAX_LENGTH)).ok).toBe(true);
    expect(planComment('PIT-3', 'x'.repeat(COMMENT_MAX_LENGTH + 1)).ok).toBe(false);
  });

  it('cleanCommentText tolerates non-strings', () => {
    expect(cleanCommentText(undefined)).toBe('');
  });
});

describe('confirmation codes', () => {
  const code = (p: ReturnType<typeof planComment>) => (p.ok ? p.change.confirmationCode : '');

  it('are stable for the same change', () => {
    expect(code(planComment('PIT-3', 'Hello'))).toBe(code(planComment('pit-3', ' Hello ')));
    expect(code(planComment('PIT-3', 'Hello'))).toMatch(/^[0-9a-f]{8}$/);
  });

  it('change when the issue, text, label or kind changes', () => {
    const codes = new Set([
      code(planComment('PIT-3', 'Hello')),
      code(planComment('PIT-4', 'Hello')),
      code(planComment('PIT-3', 'Hello!')),
      code(planFlagBlocked('PIT-3', ['blocked'])),
      code(planFlagBlocked('PIT-3', ['on-hold'])),
    ]);
    expect(codes.size).toBe(5);
  });

  it('only the exact code confirms', () => {
    const plan = planComment('PIT-3', 'Hello');
    if (!plan.ok) throw new Error('plan failed');
    const c = plan.change.confirmationCode;
    expect(isConfirmed(plan.change, c)).toBe(true);
    expect(isConfirmed(plan.change, ` ${c.toUpperCase()} `)).toBe(true);
    expect(isConfirmed(plan.change, undefined)).toBe(false);
    expect(isConfirmed(plan.change, '')).toBe(false);
    expect(isConfirmed(plan.change, 'yes')).toBe(false);
    expect(isConfirmed(plan.change, true)).toBe(false);
  });
});

describe('toAdf', () => {
  it('splits paragraphs on blank lines and keeps single newlines as breaks', () => {
    expect(toAdf('One\nTwo\n\nThree')).toEqual({
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'One' }, { type: 'hardBreak' }, { type: 'text', text: 'Two' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Three' }] },
      ],
    });
  });
});
