import { describe, expect, it, vi } from 'vitest';
import { FAILURE_COPY } from '../src/domain/failure';

vi.mock('../src/raceService', async () => {
  const { JiraRequestError } = await import('../src/jira/client');
  const fail = async () => {
    throw new JiraRequestError(400, 'permission_denied', "The value 'PIT' does not exist for the field 'project'.");
  };
  return { getRaceState: fail, getRiskRadar: fail, runStrategy: fail, isDemo: async () => false };
});

const { draftUpdateAction, forecastAction, riskAction, simulateAction } = await import('../src/actions/rovoActions');

const WORDING = "Project not found, or you don't have access to it.";

describe('permission-denied wording', () => {
  it('does not claim to know whether the project is missing or hidden', () => {
    expect(FAILURE_COPY.permission_denied.hint).toBe(WORDING);
  });

  it('is what every Rovo action returns when Jira hides the project', async () => {
    for (const action of [forecastAction, riskAction, simulateAction, draftUpdateAction]) {
      expect(await action({ projectKey: 'PIT' })).toEqual({
        error: { code: 'permission_denied', explanation: WORDING },
      });
    }
  });
});
