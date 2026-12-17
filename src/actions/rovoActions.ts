import { NO_FINISH_VERDICT, noFinishReason } from '../domain/forecast';
import { FAILURE_COPY } from '../domain/failure';
import { hasReliableForecast } from '../domain/readiness';
import { buildStakeholderUpdate, renderStakeholderUpdate } from '../domain/stakeholderUpdate';
import {
  isConfirmed,
  normalizeIssueKey,
  planComment,
  planFlagBlocked,
  planMoveToNextSprint,
  projectKeyOf,
  toAdf,
} from '../domain/jiraChanges';
import { addIssueComment, addIssueLabel, fetchNextSprint, JiraRequestError, moveIssueToSprint } from '../jira/client';
import { findRaceStrategy, getRaceState, getRiskRadar, isDemo, runStrategy } from '../raceService';
import { describeStrategy } from '../domain/optimiser';
import { getRaceConfig } from '../storage/snapshots';
import { boxEpic, confirmThenWrite, isDemoTarget } from '../changes';
import { DEMO_NOTE } from '../domain/demoRace';

const DEMO_NEXT_SPRINT = { id: 5, name: 'Demo sprint 5', startDate: null };

/** Added to every answer about the demo race, so the agent says it is example data. */
const demoFields = (source: string) => (source === 'demo' ? { demo: true, note: DEMO_NOTE } : {});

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
  issueKey?: string;
  epicKey?: string;
  comment?: string;
  confirmationCode?: string;
  /** preview-change: which write action to preview. */
  change?: string;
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
    ...demoFields(state.source),
    projectKey: state.projectKey,
    targetDate: payload.targetDate ?? f.targetDate,
    // Null rather than a fake 0% / two-years-out date when there's no history.
    forecastAvailable: reliable,
    onTimeProbability: reliable ? f.onTimeProbability : null,
    // Null means that share of simulated races never finished: there is no date to quote.
    p50: reliable ? f.p50Date : null,
    p85: reliable ? f.p85Date : null,
    p95: reliable ? f.p95Date : null,
    finishInSight: reliable ? f.finishInSight : null,
    noFinishReason: reliable && !f.finishInSight ? `${NO_FINISH_VERDICT}: ${noFinishReason(f)}` : null,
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
  const projectKey = requireProject(payload);
  const radar = await getRiskRadar(projectKey);
  const demo = (await isDemo(projectKey)) ? demoFields('demo') : {};
  return { ...demo, epics: radar.slice(0, 8).map((c) => ({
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
  })) };
});

export const simulateAction = (payload: ActionPayload) => guarded(async () => {
  const cutEpics = (payload.cutEpics ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const projectKey = requireProject(payload);
  const demo = (await isDemo(projectKey)) ? demoFields('demo') : {};
  const result = await runStrategy(projectKey, {
    cutEpics,
    capacityChangePct: Number(payload.capacityChangePct ?? 0),
  });
  return {
    ...demo,
    scenario: result.description,
    // Null = no P85 finish inside the forecast horizon; never a date.
    baselineP85: result.baseline.p85Date,
    scenarioP85: result.scenario.p85Date,
    baselineFinishInSight: result.baseline.finishInSight,
    scenarioFinishInSight: result.scenario.finishInSight,
    daysSavedP85: result.daysSavedP85,
    baselineOnTime: result.baseline.onTimeProbability,
    scenarioOnTime: result.scenario.onTimeProbability,
  };
});

/**
 * "Find a way to make the date": the cheapest strategy (box epics, add capacity)
 * that makes the target likely, from the deterministic optimiser.
 */
export const findStrategyAction = (payload: ActionPayload) => guarded(async () => {
  const projectKey = requireProject(payload);
  const [demo, state, r] = await Promise.all([isDemo(projectKey), getRaceState(projectKey), findRaceStrategy(projectKey)]);
  const names = new Map(state.cars.map((c) => [c.epicKey, c.name]));
  return {
    ...(demo ? demoFields('demo') : {}),
    verdict: r.verdict,
    recommendation: describeStrategy(r, (k) => names.get(k) ?? k),
    boxEpics: r.best?.scenario.cutEpics ?? [],
    capacityChangePct: r.best?.scenario.capacityChangePct ?? 0,
    baselineOnTime: r.baselineOnTime,
    strategyOnTime: r.best?.onTime ?? null,
    baselineP85: r.result?.baseline.p85Date ?? null,
    strategyP85: r.result?.scenario.p85Date ?? null,
    strategiesSimulated: r.tried,
    safeBar: r.safeBar,
  };
});

/**
 * A ready-to-send status update. `text` is complete on its own; the agent may
 * reword it for tone but the structured fields carry the numbers it must keep.
 */
export const draftUpdateAction = (payload: ActionPayload) => guarded(async () => {
  const state = await getRaceState(requireProject(payload));
  const update = buildStakeholderUpdate(state);
  return { ...demoFields(state.source), ...update, text: renderStakeholderUpdate(update) };
});

// ---------- Write actions: preview first, write only with the echoed code ----------

/** Names the write action a preview belongs to, so the agent knows what to call with the code. */
async function confirmWith<T>(action: WriteAction, result: Promise<T>): Promise<T & { confirmWith?: WriteAction }> {
  const r = await result;
  const pending = !!r && typeof r === 'object' && (r as { status?: unknown }).status === 'needs_confirmation';
  return (pending ? { ...r, confirmWith: action } : r) as T & { confirmWith?: WriteAction };
}
// In demo mode (or for DEMO-* keys) the same handshake runs, but nothing is written.

/** Adds the project's blocked label to one issue (after confirmation). */
export const flagBlockedAction = (payload: ActionPayload) => confirmWith('flag-blocked', guarded(async () => {
  const issueKey = normalizeIssueKey(payload.issueKey);
  const demo = await isDemoTarget(issueKey);
  // The label comes from the issue's own project setup, so read that first.
  const labels = issueKey ? (demo ? ['blocked'] : (await getRaceConfig(projectKeyOf(issueKey))).blockedLabels) : [];
  const plan = planFlagBlocked(payload.issueKey, labels);
  return confirmThenWrite(plan, payload.confirmationCode, async () => {
    if (plan.ok) await addIssueLabel(plan.change.issueKey, plan.change.label!);
  }, demo);
}));

/** Posts a comment on one issue as the user (after confirmation). */
export const commentAction = (payload: ActionPayload) => confirmWith('comment-on-issue', guarded(async () => {
  const demo = await isDemoTarget(normalizeIssueKey(payload.issueKey));
  const plan = planComment(payload.issueKey, payload.comment);
  return confirmThenWrite(plan, payload.confirmationCode, async () => {
    if (plan.ok) await addIssueComment(plan.change.issueKey, toAdf(plan.change.text!));
  }, demo);
}));

/** Moves one issue into the project's next (not yet started) sprint, after confirmation. */
export const moveToNextSprintAction = (payload: ActionPayload) => confirmWith('move-to-next-sprint', guarded(async () => {
  const issueKey = normalizeIssueKey(payload.issueKey);
  const demo = await isDemoTarget(issueKey);
  // Looked up again on the confirming call: if the next sprint changed, the code won't match.
  const next = demo ? DEMO_NEXT_SPRINT : issueKey ? await fetchNextSprint(projectKeyOf(issueKey)) : null;
  const plan = planMoveToNextSprint(payload.issueKey, next);
  return confirmThenWrite(plan, payload.confirmationCode, async () => {
    if (plan.ok) await moveIssueToSprint(plan.change.sprintId!, plan.change.issueKey);
  }, demo);
}));

/** Boxes an epic: its open items in the current sprint move to the next sprint, after confirmation. */
export const boxEpicAction = (payload: ActionPayload) =>
  confirmWith('box-epic', guarded(() => boxEpic(payload.epicKey ?? payload.issueKey, payload.confirmationCode)));

/** The write actions preview-change can preview, by their manifest key. */
export const WRITE_ACTIONS = ['box-epic', 'move-to-next-sprint', 'flag-blocked', 'comment-on-issue'] as const;
type WriteAction = (typeof WRITE_ACTIONS)[number];

const isWriteAction = (v: unknown): v is WriteAction => typeof v === 'string' && (WRITE_ACTIONS as readonly string[]).includes(v);

/**
 * The read-only half of every write: a preview with its confirmation code. A
 * GET action, so Rovo shows no review card for it. The user's one confirmation
 * is then Rovo's own card on the write action (UPDATE/CREATE), which only writes
 * with this code. Any confirmationCode sent here is ignored: this never writes.
 */
export const previewChangeAction = async (payload: ActionPayload) => {
  const change = typeof payload.change === 'string' ? payload.change.trim().toLowerCase() : payload.change;
  if (!isWriteAction(change)) {
    return { status: 'invalid', reason: `change must be one of: ${WRITE_ACTIONS.join(', ')}.` };
  }
  const inputs = { ...payload, confirmationCode: undefined };
  return change === 'box-epic' ? await boxEpicAction(inputs)
    : change === 'move-to-next-sprint' ? await moveToNextSprintAction(inputs)
    : change === 'flag-blocked' ? await flagBlockedAction(inputs)
    : await commentAction(inputs);
};
