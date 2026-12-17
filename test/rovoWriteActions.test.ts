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
const { commentAction, flagBlockedAction, previewChangeAction } = await import('../src/actions/rovoActions');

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

describe('preview-change (one confirmation: preview is read-only, the write action carries the code)', () => {
  it('previews a write without making it and names the action that confirms it', async () => {
    const res = await previewChangeAction({ change: 'flag-blocked', issueKey: 'PIT-7' });
    expect(res).toMatchObject({ status: 'needs_confirmation', issueKey: 'PIT-7', confirmWith: 'flag-blocked' });
    expect(jira.addIssueLabel).not.toHaveBeenCalled();
  });

  it('never writes, even when handed a valid code', async () => {
    const first = (await previewChangeAction({ change: 'flag-blocked', issueKey: 'PIT-7' })) as { confirmationCode: string };
    const res = await previewChangeAction({ change: 'flag-blocked', issueKey: 'PIT-7', confirmationCode: first.confirmationCode });
    expect(res).toMatchObject({ status: 'needs_confirmation' });
    expect(jira.addIssueLabel).not.toHaveBeenCalled();
  });

  it("the preview's code makes the write action write on its first call", async () => {
    const preview = (await previewChangeAction({ change: 'comment-on-issue', issueKey: 'PIT-2', comment: 'Waiting on the API team.' })) as { confirmationCode: string; confirmWith: string };
    expect(preview.confirmWith).toBe('comment-on-issue');
    const res = await commentAction({ issueKey: 'PIT-2', comment: 'Waiting on the API team.', confirmationCode: preview.confirmationCode });
    expect(res).toMatchObject({ status: 'done' });
    expect(jira.addIssueComment).toHaveBeenCalledTimes(1);
  });

  it('the instruction tells the agent to call the write action, not to ask again', async () => {
    const res = (await previewChangeAction({ change: 'flag-blocked', issueKey: 'PIT-7' })) as { instruction: string };
    expect(res.instruction).toMatch(/confirmWith/);
    expect(res.instruction).toMatch(/only confirmation/);
  });

  it('an unknown change is refused', async () => {
    expect(await previewChangeAction({ change: 'delete-everything', issueKey: 'PIT-7' })).toMatchObject({ status: 'invalid' });
    expect(await previewChangeAction({ issueKey: 'PIT-7' })).toMatchObject({ status: 'invalid' });
  });

  it('box-epic previews for a demo epic and says it is demo', async () => {
    const res = await previewChangeAction({ change: 'Box-Epic', epicKey: 'DEMO-1' });
    expect(res).toMatchObject({ status: 'needs_confirmation', issueKey: 'DEMO-1', confirmWith: 'box-epic', demo: true });
  });
});
