import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isProjectKey, withTrackedProject } from '../src/domain/tracking';

describe('withTrackedProject', () => {
  it('adds a new project to an empty or missing list', () => {
    expect(withTrackedProject(undefined, 'PIT')).toEqual(['PIT']);
    expect(withTrackedProject([], 'PIT')).toEqual(['PIT']);
  });

  it('appends without disturbing existing projects', () => {
    expect(withTrackedProject(['OPS', 'WEB'], 'PIT')).toEqual(['OPS', 'WEB', 'PIT']);
  });

  it('returns null when already tracked, so nothing is written', () => {
    expect(withTrackedProject(['OPS', 'PIT'], 'PIT')).toBeNull();
  });

  it('refuses keys Jira would never issue', () => {
    for (const bad of ['', 'pit', '1PIT', 'PI T', 'PIT-1']) {
      expect(withTrackedProject([], bad)).toBeNull();
    }
  });

  it('drops corrupt stored entries when it rewrites the list', () => {
    expect(withTrackedProject(['OPS', 'OPS', 42, null, 'bad key'], 'PIT')).toEqual(['OPS', 'PIT']);
    expect(withTrackedProject({ not: 'a list' }, 'PIT')).toEqual(['PIT']);
  });

  it('accepts digits and underscores after the first letter', () => {
    expect(isProjectKey('PIT2')).toBe(true);
    expect(isProjectKey('PIT_WALL')).toBe(true);
  });
});

// --- getRaceState resolver: tracking on first open ---------------------------

const getRaceState = vi.fn();
const trackProject = vi.fn();

vi.mock('@forge/resolver', () => ({
  default: class {
    defs: Record<string, (req: unknown) => unknown> = {};
    define(key: string, fn: (req: unknown) => unknown) {
      this.defs[key] = fn;
    }
    getDefinitions() {
      return this.defs;
    }
  },
}));
vi.mock('../src/raceService', () => ({ getRaceState, runStrategy: vi.fn(), isDemo: async () => false }));
vi.mock('../src/llm/raceEngineer', () => ({ writeRaceReport: vi.fn() }));
vi.mock('../src/storage/snapshots', () => ({
  getRaceConfig: vi.fn(),
  saveRaceConfig: vi.fn(),
  trackProject,
}));

const { handler } = (await import('../src/resolvers/index')) as unknown as {
  handler: Record<string, (req: { payload: unknown; context: unknown }) => Promise<any>>;
};
const { JiraRequestError } = await import('../src/jira/client');

const openPage = () =>
  handler.getRaceState!({ payload: {}, context: { extension: { project: { key: 'PIT' } } } });

describe('getRaceState resolver', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('tracks the project once the race loads', async () => {
    getRaceState.mockResolvedValue({ cars: [] });
    trackProject.mockResolvedValue(undefined);
    expect(await openPage()).toEqual({ ok: true, data: { cars: [] } });
    expect(trackProject).toHaveBeenCalledWith('PIT');
  });

  it('does not track a project the user cannot load', async () => {
    getRaceState.mockRejectedValue(new JiraRequestError(400, 'permission_denied', 'no'));
    const result = await openPage();
    expect(result.ok).toBe(false);
    expect(trackProject).not.toHaveBeenCalled();
  });

  it('still returns the race when tracking storage fails', async () => {
    getRaceState.mockResolvedValue({ cars: [] });
    trackProject.mockRejectedValue(new Error('kvs down'));
    expect(await openPage()).toEqual({ ok: true, data: { cars: [] } });
  });
});
