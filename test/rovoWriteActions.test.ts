import { beforeEach, describe, expect, it, vi } from 'vitest';

const jira = vi.hoisted(() => ({
  addIssueLabel: vi.fn(async () => {}),
  addIssueComment: vi.fn(async () => ({ id: '10001' })),
}));
const storage = vi.hoisted(() => ({
  getRaceConfig: vi.fn(async (_projectKey: string) => ({ blockedLabels: ['blocked'] })),
}));

vi.mock('../src/jira/client', async () => {
  const actual = await vi.importActual<typeof import('../src/jira/client')>('../src/jira/client');
  return { ...actual, ...jira };
});
vi.mock('../src/storage/snapshots', () => storage);
vi.mock('../src/raceService', () => ({ isDemo: async () => false }));

const { JiraRequestError } = await import('../src/jira/client');
const { commentAction, flagBlockedAction } = await import('../src/actions/rovoActions');

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('flag-blocked', () => {
  it('previews without writing, using the label from that project', async () => {
    const res = await flagBlockedAction({ issueKey: 'pit-7' });
    expect(res).toMatchObject({ status: 'needs_confirmation', issueKey: 'PIT-7', label: 'blocked' });
    expect(storage.getRaceConfig).toHaveBeenCalledWith('PIT');
    expect(jira.addIssueLabel).not.toHaveBeenCalled();
  });

  it('writes once the preview code comes back', async () => {
    const preview = (await flagBlockedAction({ issueKey: 'PIT-7' })) as { confirmationCode: string };
    const res = await flagBlockedAction({ issueKey: 'PIT-7', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ status: 'done', issueKey: 'PIT-7' });
    expect(jira.addIssueLabel).toHaveBeenCalledTimes(1);
    expect(jira.addIssueLabel).toHaveBeenCalledWith('PIT-7', 'blocked');
  });

  it('a code for another issue does not write', async () => {
    const preview = (await flagBlockedAction({ issueKey: 'PIT-7' })) as { confirmationCode: string };
    const res = await flagBlockedAction({ issueKey: 'PIT-8', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ status: 'needs_confirmation', issueKey: 'PIT-8' });
    expect((res as { instruction: string }).instruction).toMatch(/differs/);
    expect(jira.addIssueLabel).not.toHaveBeenCalled();
  });

  it('a bad key never reaches storage or Jira', async () => {
    expect(await flagBlockedAction({ issueKey: 'not a key', confirmationCode: 'abc' })).toMatchObject({ status: 'invalid' });
    expect(storage.getRaceConfig).not.toHaveBeenCalled();
    expect(jira.addIssueLabel).not.toHaveBeenCalled();
  });

  it('no blocked label in setup means nothing to do', async () => {
    storage.getRaceConfig.mockResolvedValueOnce({ blockedLabels: [] });
    expect(await flagBlockedAction({ issueKey: 'PIT-7' })).toMatchObject({ status: 'invalid' });
  });
});

describe('comment-on-issue', () => {
  it('previews the exact text, then posts it as ADF', async () => {
    const preview = (await commentAction({ issueKey: 'PIT-7', comment: 'Waiting on the API.' })) as {
      status: string;
      comment: string;
      confirmationCode: string;
    };
    expect(preview).toMatchObject({ status: 'needs_confirmation', comment: 'Waiting on the API.' });
    expect(jira.addIssueComment).not.toHaveBeenCalled();

    const res = await commentAction({
      issueKey: 'PIT-7',
      comment: 'Waiting on the API.',
      confirmationCode: preview.confirmationCode,
    });
    expect(res).toMatchObject({ status: 'done' });
    expect(jira.addIssueComment).toHaveBeenCalledTimes(1);
    expect(jira.addIssueComment).toHaveBeenCalledWith('PIT-7', {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Waiting on the API.' }] }],
    });
  });

  it('edited text after the preview needs a new confirmation', async () => {
    const preview = (await commentAction({ issueKey: 'PIT-7', comment: 'Draft' })) as { confirmationCode: string };
    const res = await commentAction({ issueKey: 'PIT-7', comment: 'Something else', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ status: 'needs_confirmation', comment: 'Something else' });
    expect(jira.addIssueComment).not.toHaveBeenCalled();
  });

  it('Jira refusals come back as data the agent can explain', async () => {
    jira.addIssueComment.mockRejectedValueOnce(new JiraRequestError(404, 'not_found', 'Issue does not exist'));
    const preview = (await commentAction({ issueKey: 'PIT-7', comment: 'Hi' })) as { confirmationCode: string };
    const res = await commentAction({ issueKey: 'PIT-7', comment: 'Hi', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('demo keys', () => {
  it('a DEMO issue goes through the preview and confirm steps but nothing is written', async () => {
    const preview = (await commentAction({ issueKey: 'DEMO-104', comment: 'Waiting on the API.' })) as { confirmationCode: string };
    expect(preview).toMatchObject({ status: 'needs_confirmation', demo: true });
    const res = await commentAction({ issueKey: 'DEMO-104', comment: 'Waiting on the API.', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ status: 'demo' });
    expect(jira.addIssueComment).not.toHaveBeenCalled();
    const flag = (await flagBlockedAction({ issueKey: 'DEMO-104' })) as { confirmationCode: string };
    await flagBlockedAction({ issueKey: 'DEMO-104', confirmationCode: flag.confirmationCode });
    expect(jira.addIssueLabel).not.toHaveBeenCalled();
    expect(storage.getRaceConfig).not.toHaveBeenCalled();
  });
});
