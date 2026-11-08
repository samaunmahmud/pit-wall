import { getRaceState, getRiskRadar, runStrategy } from '../raceService';

/**
 * Rovo action handlers. Inputs arrive on the payload as declared in manifest.yml.
 * They return compact, factual JSON so the agent can't invent numbers.
 * These are reusable: any Rovo agent can call them as tools.
 */

interface ActionPayload {
  projectKey?: string;
  targetDate?: string;
  cutEpics?: string;
  capacityChangePct?: number;
  context?: unknown;
}

function requireProject(p: ActionPayload): string {
  if (!p.projectKey) throw new Error('projectKey is required');
  return p.projectKey.trim().toUpperCase();
}

export async function forecastAction(payload: ActionPayload) {
  const state = await getRaceState(requireProject(payload));
  const f = state.forecast;
  return {
    projectKey: state.projectKey,
    targetDate: payload.targetDate ?? f.targetDate,
    onTimeProbability: f.onTimeProbability,
    p50: f.p50Date,
    p85: f.p85Date,
    p95: f.p95Date,
    trials: f.trials,
    radio: state.radio.map((r) => `[${r.priority.toUpperCase()}] ${r.message}`),
  };
}

export async function riskAction(payload: ActionPayload) {
  const radar = await getRiskRadar(requireProject(payload));
  return radar.slice(0, 8).map((c) => ({
    epic: `${c.epicKey} ${c.name}`,
    state: c.state,
    riskScore: c.riskScore,
    progressPct: Math.round(c.progress * 100),
    pace: c.pace,
    tyreWear: c.tyreWear,
    engineTemp: c.engineTemp,
    blockers: c.blockers,
    oldestBlockerDays: c.oldestBlockerDays,
    addedSinceStart: c.addedSinceStart,
  }));
}

export async function simulateAction(payload: ActionPayload) {
  const cutEpics = (payload.cutEpics ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const result = await runStrategy(requireProject(payload), {
    cutEpics,
    capacityChangePct: Number(payload.capacityChangePct ?? 0),
  });
  return {
    scenario: result.description,
    baselineP85: result.baseline.p85Date,
    scenarioP85: result.scenario.p85Date,
    daysSavedP85: result.daysSavedP85,
    baselineOnTime: result.baseline.onTimeProbability,
    scenarioOnTime: result.scenario.onTimeProbability,
  };
}
