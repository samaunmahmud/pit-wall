import { describe, expect, it } from 'vitest';
import { contextRadioCalls, issueAri, issueIdFromAri, summarizeEpicContext, type LinkedWork } from '../src/domain/context';

const w = (key: string, relation: LinkedWork['relation'], open = true): LinkedWork => ({ key, projectKey: key.split('-')[0]!, open, relation });

describe('summarizeEpicContext', () => {
  it('is null when nothing is linked', () => {
    expect(summarizeEpicContext('PIT', 'PIT-3', [])).toBeNull();
    expect(summarizeEpicContext('PIT', 'PIT-3', [w('PIT-3', 'linked')])).toBeNull();
  });

  it('counts open work in other projects as blockers and the rest as linked', () => {
    const c = summarizeEpicContext('PIT', 'PIT-3', [w('OPS-7', 'blocked_by'), w('OPS-9', 'linked'), w('WEB-2', 'linked'), w('OPS-1', 'blocked_by', false)])!;
    expect(c.openBlockers.map((x) => x.key)).toEqual(['OPS-7']);
    expect(c.chip).toBe('Blocked by OPS');
    expect(c.line).toBe('Linked: 1 open blocker in OPS, 3 related items in OPS and WEB.');
  });

  it('does not call same-project work a cross-team blocker', () => {
    const c = summarizeEpicContext('PIT', 'PIT-3', [w('PIT-40', 'blocked_by')])!;
    expect(c.openBlockers).toEqual([]);
    expect(c.chip).toBe('1 linked');
    expect(c.line).toBe('Linked: 1 related item in PIT.');
  });

  it('keeps one entry per work item, preferring the blocking relation', () => {
    const c = summarizeEpicContext('PIT', 'PIT-3', [w('OPS-7', 'linked'), w('OPS-7', 'blocked_by')])!;
    expect(c.links).toHaveLength(1);
    expect(c.links[0]!.relation).toBe('blocked_by');
  });
});

describe('contextRadioCalls', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const blocked = summarizeEpicContext('PIT', 'PIT-3', [w('OPS-7', 'blocked_by')])!;
  const linked = summarizeEpicContext('PIT', 'PIT-4', [w('OPS-9', 'linked')])!;

  it('calls out only epics held up by another team, as a watch', () => {
    const calls = contextRadioCalls({ available: true, epics: [blocked, linked] }, { 'PIT-3': 'Mobile checkout' }, now);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ priority: 'warning', epicKey: 'PIT-3' });
    expect(calls[0]!.message).toBe("Mobile checkout: blocked by OPS-7 in OPS. Another team's work: talk to them early.");
  });

  it('says nothing when the graph is unavailable', () => {
    expect(contextRadioCalls({ available: false, epics: [blocked] }, {}, now)).toEqual([]);
  });
});

describe('work item ARIs', () => {
  it('round-trips an issue id', () => {
    const ari = issueAri('a436116f-02ce-4520-8fbb-7301462a1674', '8843576');
    expect(ari).toBe('ari:cloud:jira:a436116f-02ce-4520-8fbb-7301462a1674:issue/8843576');
    expect(issueIdFromAri(ari)).toBe('8843576');
    expect(issueIdFromAri('ari:cloud:identity::user/5fb4')).toBeNull();
  });
});
