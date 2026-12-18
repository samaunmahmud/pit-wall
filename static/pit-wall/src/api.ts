import { isFailureCode, type FailureCode, type Result } from '@domain/failure';
import type { OptimiserResult } from '@domain/optimiser';
import type { SprintMove } from '@domain/jiraChanges';
import type { CarTelemetry, RaceConfig, RaceState, StrategyResult, StrategyScenario, TelemetrySnapshot } from '@domain/types';
import type { RaceContext } from '@domain/context';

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
  const { invoke } = await bridge();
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

/** Mock mode's API, loaded on first use and only outside Jira. */
let mockModule: Promise<typeof import('./mockApi')> | null = null;
const mockApi = () => (mockModule ??= import('./mockApi'));

/** Inside Jira, start loading the bridge with the page, not after the first render. */
const bridge = () => import('@forge/bridge');
if (inForge) void bridge();

export async function fetchRaceState(): Promise<RaceState> {
  if (!inForge) return (await mockApi()).fetchRaceState();
  return call<RaceState>('getRaceState');
}

/** Switches the built-in demo race on or off for this project and returns the race to show. */
export async function setDemo(on: boolean): Promise<RaceState> {
  if (!inForge) return (await mockApi()).setDemo(on);
  return call<RaceState>('setDemo', { on });
}

/** Up to two weeks of daily telemetry. Mock mode derives it from the cars on screen. */
export async function fetchSnapshots(cars: CarTelemetry[]): Promise<TelemetrySnapshot[]> {
  if (!inForge) return (await mockApi()).fetchSnapshots(cars);
  return call<TelemetrySnapshot[]>('getSnapshots');
}

export async function fetchStrategy(scenario: StrategyScenario): Promise<StrategyResult> {
  if (!inForge) return (await mockApi()).fetchStrategy(scenario);
  return call<StrategyResult>('simulate', { ...scenario });
}

/** "Find a way to make the date": the cheapest strategy that makes the target likely. */
export async function fetchBestStrategy(): Promise<OptimiserResult> {
  if (!inForge) return (await mockApi()).fetchBestStrategy();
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
  if (!inForge) return (await mockApi()).boxEpic(epicKey, confirmationCode);
  return call<BoxOutcome>('boxEpic', { epicKey, confirmationCode });
}

/** Puts boxed items back into the sprints they came from. */
export async function undoBox(moves: SprintMove[]): Promise<{ status: 'done' | 'demo'; items: number }> {
  if (!inForge) return (await mockApi()).undoBox(moves);
  return call<{ status: 'done' | 'demo'; items: number }>('undoBox', { moves });
}

/** Teamwork Graph context for the epics; `available: false` when it's switched off or failed. */
export async function fetchContext(): Promise<RaceContext> {
  if (!inForge) return (await mockApi()).fetchContext();
  return call<RaceContext>('getContext');
}

export interface RaceReport {
  text: string;
  /** llm = written by the model; fallback = the model was unavailable, so the radio calls instead. */
  source: 'llm' | 'fallback' | 'mock';
}

export async function fetchRaceReport(race: RaceState): Promise<RaceReport> {
  if (!inForge) return (await mockApi()).fetchRaceReport(race);
  return call<RaceReport>('raceReport');
}

export type RaceSetup = Omit<RaceConfig, 'projectKey'>;

export async function fetchConfig(): Promise<RaceConfig> {
  if (!inForge) return (await mockApi()).fetchConfig();
  return call<RaceConfig>('getConfig');
}

/** Saving also registers the project for the daily telemetry snapshot. */
export async function saveConfig(setup: RaceSetup): Promise<RaceConfig> {
  if (!inForge) return (await mockApi()).saveConfig(setup);
  return call<RaceConfig>('saveConfig', { config: setup });
}

/**
 * Opens a site-relative Jira URL (starting with "/") in a new tab. Forge's router
 * opens relative URLs without asking the user. Mock mode has no Jira to open, so
 * this resolves false and the UI says so instead.
 */
export async function openInJira(path: string): Promise<boolean> {
  if (!inForge || !path.startsWith('/')) return false;
  const { router } = await bridge();
  await router.open(path);
  return true;
}
