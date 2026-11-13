import { FAILURE_COPY } from '../domain/failure';
import { hasReliableForecast } from '../domain/readiness';
import { buildStakeholderUpdate, renderStakeholderUpdate } from '../domain/stakeholderUpdate';
import { JiraRequestError } from '../jira/client';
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

/**
 * Jira failures come back as data the agent can explain ("you don't have access")
 * instead of a crashed tool call. Anything unexpected still throws.
 */
async function guarded<T>(fn: () => Promise<T>): Promise<T | { error: { code: string; explanation: string } }> {
  try {
    return await fn();
  } catch (err) {
    if (!(err instanceof JiraRequestError)) throw err;
    console.error(`Rovo action failed [${err.code}]`, err);
    return { error: { code: err.code, explanation: FAILURE_COPY[err.code].hint } };
  }
}

export const forecastAction = (payload: ActionPayload) => guarded(async () => {
  const state = await getRaceState(requireProject(payload));
  const f = state.forecast;
  const reliable = hasReliableForecast(state.notices);
  return {
    projectKey: state.projectKey,
    targetDate: payload.targetDate ?? f.targetDate,
    // Null rather than a fake 0% / two-years-out date when there's no history.
    forecastAvailable: reliable,
    onTimeProbability: reliable ? f.onTimeProbability : null,
    p50: reliable ? f.p50Date : null,
    p85: reliable ? f.p85Date : null,
    p95: reliable ? f.p95Date : null,
    trials: f.trials,
    // Short-term commitment check: the active sprint, or the race setup number.
    qualifying: state.qualifying
      ? {
          source: state.qualifying.source,
          window: state.qualifying.label,
          windowEnds: state.qualifying.endDate,
          itemsToFinish: state.qualifying.committed,
          daysLeft: state.qualifying.days,
          verdict: state.qualifying.verdict,
          finishProbability: state.qualifying.verdict === 'no_history' ? null : state.qualifying.probability,
          safeItems: state.qualifying.verdict === 'no_history' ? null : state.qualifying.confidentItems,
          summary: state.qualifying.summary,
        }
      : null,
    notices: state.notices.map((n) => `[${n.severity.toUpperCase()}] ${n.title}: ${n.detail}`),
    radio: state.radio.map((r) => `[${r.priority.toUpperCase()}] ${r.message}`),
  };
});

export const riskAction = (payload: ActionPayload) => guarded(async () => {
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
});

export const simulateAction = (payload: ActionPayload) => guarded(async () => {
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
});

/**
 * A ready-to-send status update. `text` is complete on its own; the agent may
 * reword it for tone but the structured fields carry the numbers it must keep.
 */
export const draftUpdateAction = (payload: ActionPayload) => guarded(async () => {
  const update = buildStakeholderUpdate(await getRaceState(requireProject(payload)));
  return { ...update, text: renderStakeholderUpdate(update) };
});
