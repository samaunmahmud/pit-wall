import { hasErrors, mergeRaceConfig, resolveRaceStart, validateRaceConfig } from '@domain/config';
import { isFailureCode } from '@domain/failure';
import {
  MOCK_DATA_SCENARIOS,
  buildMockData,
  buildMockRace,
  buildMockSnapshots,
  mockRaceConfig,
  mockStrategyContext,
  type MockDataScenario,
} from '@domain/mockRace';
import { simulateStrategy } from '@domain/strategy';
import { buildDemoData, buildDemoRace, demoSnapshots, demoStrategyContext, isDemoIssueKey } from '@domain/demoRace';
import { findStrategy, struggling, type OptimiserResult } from '@domain/optimiser';
import { isConfirmed, planBoxEpic, type SprintMove } from '@domain/jiraChanges';
import type { CarTelemetry, RaceConfig, RaceState, StrategyResult, StrategyScenario, TelemetrySnapshot } from '@domain/types';
import { PitWallError, type BoxOutcome, type RaceReport, type RaceSetup } from './api';
import { summarizeEpicContext, type RaceContext } from '@domain/context';

/**
 * Local mock mode (`npm run dev:ui`): the same API as the resolvers, answered from the
 * deterministic mock race in the browser. Loaded only outside Jira, so none of this
 * code is in the first load inside Forge.
 */

/** `?scenario=no_epics` (etc.) previews empty and error states locally. Data scenarios change the mock race; failure codes make every call fail. */
const mockScenario = (() => {
  const s = new URLSearchParams(window.location.search).get('scenario') ?? 'normal';
  if ((MOCK_DATA_SCENARIOS as readonly string[]).includes(s)) return s as MockDataScenario;
  if (isFailureCode(s)) return s;
  return 'normal' as const;
})();

async function mock<T>(produce: () => T): Promise<T> {
  if (isFailureCode(mockScenario)) {
    await new Promise((r) => setTimeout(r, 400));
    throw new PitWallError(mockScenario, `Mock failure: ${mockScenario}`);
  }
  return produce();
}

const mockData = (): MockDataScenario => (isFailureCode(mockScenario) ? 'normal' : mockScenario);

/** The demo switch; `?demo=1` starts in demo, for screenshots. */
let mockDemo = new URLSearchParams(window.location.search).get('demo') === '1';
const MOCK_PROJECT = 'PIT';

/** The setup lives in memory so the settings panel works locally. Resets on reload. */
let mockConfig: RaceConfig | null = null;
const currentMockConfig = () => (mockConfig ??= mockRaceConfig());
const mockContext = () => (mockDemo ? demoStrategyContext(MOCK_PROJECT) : mockStrategyContext(new Date(), currentMockConfig(), mockData()));
const raceNow = () => (mockDemo ? buildDemoRace(MOCK_PROJECT) : buildMockRace(new Date(), currentMockConfig(), mockData()));

export const fetchRaceState = (): Promise<RaceState> => mock(raceNow);

export function setDemo(on: boolean): Promise<RaceState> {
  mockDemo = on;
  return fetchRaceState();
}

export const fetchSnapshots = (cars: CarTelemetry[]): Promise<TelemetrySnapshot[]> =>
  mock(() => (mockDemo ? demoSnapshots(MOCK_PROJECT) : buildMockSnapshots(cars, new Date(), mockData())));

export const fetchStrategy = (scenario: StrategyScenario): Promise<StrategyResult> => mock(() => simulateStrategy(mockContext(), scenario));

export const fetchBestStrategy = (): Promise<OptimiserResult> => mock(() => findStrategy(mockContext(), struggling(raceNow().cars)));

export const boxEpic = (epicKey: string, confirmationCode?: string): Promise<BoxOutcome> =>
  mock((): BoxOutcome => {
    const items = mockDemo || isDemoIssueKey(epicKey) ? buildDemoData().items : buildMockData(new Date()).items;
    const moves = items.filter((i) => i.epicKey === epicKey && i.statusCategory !== 'done').map((i) => ({ issueKey: i.key, fromSprintId: 7 }));
    const plan = planBoxEpic(epicKey, moves, { id: 8, name: mockDemo ? 'Demo sprint 5' : 'PIT Sprint 8', startDate: null });
    if (!plan.ok) return { status: 'invalid', reason: plan.reason };
    const c = plan.change;
    const preview = { issueKey: c.issueKey, summary: c.summary, sprint: c.sprintName, items: c.moves!.length };
    if (!isConfirmed(c, confirmationCode)) return { status: 'needs_confirmation', ...preview, confirmationCode: c.confirmationCode, ...(mockDemo ? { demo: true as const } : {}) };
    if (mockDemo) return { status: 'demo', ...preview, note: 'Demo mode: nothing was changed in Jira.' };
    return { status: 'done', ...preview, undo: c.moves };
  });

export const undoBox = (moves: SprintMove[]): Promise<{ status: 'done' | 'demo'; items: number }> =>
  mock(() => ({ status: mockDemo ? ('demo' as const) : ('done' as const), items: moves.length }));

export const fetchRaceReport = (race: RaceState): Promise<RaceReport> =>
  mock(() => ({ text: race.radio.map((r) => r.message).join('\n'), source: 'mock' as const }));

export const fetchConfig = (): Promise<RaceConfig> => mock(currentMockConfig);

/** Off in mock mode unless `?twg=1`, so screenshots match a site without Teamwork Graph. */
export const fetchContext = (): Promise<RaceContext> =>
  mock(() => {
    if (mockDemo || new URLSearchParams(window.location.search).get('twg') !== '1') return { available: false, epics: [] };
    const blocker = { key: 'OPS-12', projectKey: 'OPS', open: true, relation: 'blocked_by' as const };
    const page = { key: 'WEB-31', projectKey: 'WEB', open: false, relation: 'linked' as const };
    return {
      available: true,
      epics: [summarizeEpicContext('PIT', 'PIT-4', [blocker, page]), summarizeEpicContext('PIT', 'PIT-2', [{ ...page, key: 'WEB-30' }])].filter(
        (e): e is NonNullable<typeof e> => e !== null,
      ),
    };
  });

export async function saveConfig(setup: RaceSetup): Promise<RaceConfig> {
  const now = new Date();
  const merged = mergeRaceConfig(currentMockConfig(), setup);
  const next = resolveRaceStart(merged, buildMockData(now).items.map((i) => i.created), now);
  const errors = validateRaceConfig(next);
  if (hasErrors(errors)) throw new PitWallError('invalid_input', Object.values(errors).join(' '));
  return (mockConfig = next);
}
