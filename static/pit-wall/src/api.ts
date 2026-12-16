import { hasErrors, mergeRaceConfig, resolveRaceStart, validateRaceConfig } from '@domain/config';
import { isFailureCode, type FailureCode, type Result } from '@domain/failure';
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

/**
 * One API for the UI. Inside Jira (Forge iframe) it calls the resolvers;
 * opened locally with `npm run dev:ui` it uses the deterministic mock race,
 * so the whole UI can be built and demoed without deploying.
 */
export const inForge = typeof window !== 'undefined' && window.self !== window.top;

/** A failure the UI knows how to present. `code` picks the copy (see FAILURE_COPY). */
export class PitWallError extends Error {
  constructor(readonly code: FailureCode, message: string) {
    super(message);
    this.name = 'PitWallError';
  }
}

/** Anything thrown by the API layer, as a coded failure. Bridge/network errors become 'unknown'. */
export function asPitWallError(e: unknown): PitWallError {
  if (e instanceof PitWallError) return e;
  return new PitWallError('unknown', String((e as Error)?.message ?? e));
}

/**
 * Resolvers return a Result ({ ok, data } | { ok, failure }). invoke() may also wrap
 * the body as { body, metadata } when metadata is requested.
 */
async function call<T>(key: string, payload?: Record<string, unknown>): Promise<T> {
  // Lazy import: @forge/bridge throws at import time outside a Jira iframe.
  const { invoke } = await import('@forge/bridge');
  let res = (await invoke(key, payload)) as unknown;
  if (res && typeof res === 'object' && 'body' in res && 'metadata' in res) res = (res as { body: unknown }).body;
  const result = res as Result<T> | undefined;
  if (!result || typeof result !== 'object' || !('ok' in result)) {
    throw new PitWallError('unknown', `Unexpected response from ${key}.`);
  }
  if (result.ok) return result.data;
  const code = isFailureCode(result.failure?.code) ? result.failure.code : 'unknown';
  throw new PitWallError(code, result.failure?.message ?? 'Request failed.');
}

/**
 * Mock mode only: `?scenario=no_epics` (etc.) previews empty and error states
 * locally. Data scenarios change the mock race; failure codes make every call fail.
 */
const mockScenario = (() => {
  if (inForge || typeof window === 'undefined') return 'normal' as const;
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

/** Mock mode's demo switch; `?demo=1` starts in demo, for screenshots. */
let mockDemo = typeof window !== 'undefined' && !inForge && new URLSearchParams(window.location.search).get('demo') === '1';
const MOCK_PROJECT = 'PIT';

/** Mock mode keeps the setup in memory so the settings panel works locally. Resets on reload. */
let mockConfig: RaceConfig | null = null;
const currentMockConfig = () => (mockConfig ??= mockRaceConfig());

export async function fetchRaceState(): Promise<RaceState> {
  if (!inForge) return mock(() => (mockDemo ? buildDemoRace(MOCK_PROJECT) : buildMockRace(new Date(), currentMockConfig(), mockData())));
  return call<RaceState>('getRaceState');
}

/** Switches the built-in demo race on or off for this project and returns the race to show. */
export async function setDemo(on: boolean): Promise<RaceState> {
  if (!inForge) {
    mockDemo = on;
    return fetchRaceState();
  }
  return call<RaceState>('setDemo', { on });
}

/** Up to two weeks of daily telemetry. Mock mode derives it from the cars on screen. */
export async function fetchSnapshots(cars: CarTelemetry[]): Promise<TelemetrySnapshot[]> {
  if (!inForge) return mock(() => (mockDemo ? demoSnapshots(MOCK_PROJECT) : buildMockSnapshots(cars, new Date(), mockData())));
  return call<TelemetrySnapshot[]>('getSnapshots');
}

export async function fetchStrategy(scenario: StrategyScenario): Promise<StrategyResult> {
  if (!inForge) return mock(() => simulateStrategy(mockContext(), scenario));
  return call<StrategyResult>('simulate', { ...scenario });
}

const mockContext = () => (mockDemo ? demoStrategyContext(MOCK_PROJECT) : mockStrategyContext(new Date(), currentMockConfig(), mockData()));

/** "Find a way to make the date": the cheapest strategy that makes the target likely. */
export async function fetchBestStrategy(): Promise<OptimiserResult> {
  if (!inForge) {
    return mock(() => {
      const race = mockDemo ? buildDemoRace(MOCK_PROJECT) : buildMockRace(new Date(), currentMockConfig(), mockData());
      return findStrategy(mockContext(), struggling(race.cars));
    });
  }
  return call<OptimiserResult>('findStrategy');
}

/** What boxing an epic answers: a preview to confirm, the result, or "demo, nothing changed". */
export type BoxOutcome =
  | { status: 'invalid'; reason: string }
  | { status: 'needs_confirmation'; issueKey: string; summary: string; sprint?: string; items?: number; confirmationCode: string; demo?: true }
  | { status: 'done'; issueKey: string; summary: string; sprint?: string; items?: number; undo?: SprintMove[] }
  | { status: 'demo'; issueKey: string; summary: string; sprint?: string; items?: number; note: string };

/** Without a code: preview only. With the preview's code: moves the epic's open sprint work to the next sprint. */
export async function boxEpic(epicKey: string, confirmationCode?: string): Promise<BoxOutcome> {
  if (!inForge) {
    return mock(() => {
      const items = mockDemo || isDemoIssueKey(epicKey) ? buildDemoData().items : buildMockData(new Date()).items;
      const moves = items.filter((i) => i.epicKey === epicKey && i.statusCategory !== 'done').map((i) => ({ issueKey: i.key, fromSprintId: 7 }));
      const plan = planBoxEpic(epicKey, moves, { id: 8, name: mockDemo ? 'Demo sprint 5' : 'PIT Sprint 8', startDate: null });
      if (!plan.ok) return { status: 'invalid' as const, reason: plan.reason };
      const c = plan.change;
      const preview = { issueKey: c.issueKey, summary: c.summary, sprint: c.sprintName, items: c.moves!.length };
      if (!isConfirmed(c, confirmationCode)) return { status: 'needs_confirmation' as const, ...preview, confirmationCode: c.confirmationCode, ...(mockDemo ? { demo: true as const } : {}) };
      if (mockDemo) return { status: 'demo' as const, ...preview, note: 'Demo mode: nothing was changed in Jira.' };
      return { status: 'done' as const, ...preview, undo: c.moves };
    });
  }
  return call<BoxOutcome>('boxEpic', { epicKey, confirmationCode });
}

/** Puts boxed items back into the sprints they came from. */
export async function undoBox(moves: SprintMove[]): Promise<{ status: 'done' | 'demo'; items: number }> {
  if (!inForge) return mock(() => ({ status: mockDemo ? ('demo' as const) : ('done' as const), items: moves.length }));
  return call<{ status: 'done' | 'demo'; items: number }>('undoBox', { moves });
}

export interface RaceReport {
  text: string;
  /** llm = written by the model; fallback = the model was unavailable, so the radio calls instead. */
  source: 'llm' | 'fallback' | 'mock';
}

export async function fetchRaceReport(race: RaceState): Promise<RaceReport> {
  if (!inForge) {
    return mock(() => ({ text: race.radio.map((r) => r.message).join('\n'), source: 'mock' as const }));
  }
  return call<RaceReport>('raceReport');
}

export type RaceSetup = Omit<RaceConfig, 'projectKey'>;

export async function fetchConfig(): Promise<RaceConfig> {
  if (!inForge) return mock(currentMockConfig);
  return call<RaceConfig>('getConfig');
}

/** Saving also registers the project for the daily telemetry snapshot. */
export async function saveConfig(setup: RaceSetup): Promise<RaceConfig> {
  if (!inForge) {
    const now = new Date();
    const merged = mergeRaceConfig(currentMockConfig(), setup);
    const next = resolveRaceStart(merged, buildMockData(now).items.map((i) => i.created), now);
    const errors = validateRaceConfig(next);
    if (hasErrors(errors)) throw new PitWallError('invalid_input', Object.values(errors).join(' '));
    return (mockConfig = next);
  }
  return call<RaceConfig>('saveConfig', { config: setup });
}

/**
 * Opens a site-relative Jira URL (starting with "/") in a new tab. Forge's router
 * opens relative URLs without asking the user. Mock mode has no Jira to open, so
 * this resolves false and the UI says so instead.
 */
export async function openInJira(path: string): Promise<boolean> {
  if (!inForge || !path.startsWith('/')) return false;
  const { router } = await import('@forge/bridge');
  await router.open(path);
  return true;
}
