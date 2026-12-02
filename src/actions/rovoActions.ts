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
  type PlanResult,
} from '../domain/jiraChanges';
import { addIssueComment, addIssueLabel, fetchNextSprint, JiraRequestError, moveIssueToSprint } from '../jira/client';
import { getRaceState, getRiskRadar, runStrategy } from '../raceService';
import { getRaceConfig } from '../storage/snapshots';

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
  comment?: string;
  confirmationCode?: string;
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
 * A ready-to-send status update. `text` is complete on its own; the agent may
 * reword it for tone but the structured fields carry the numbers it must keep.
 */
export const draftUpdateAction = (payload: ActionPayload) => guarded(async () => {
  const update = buildStakeholderUpdate(await getRaceState(requireProject(payload)));
  return { ...update, text: renderStakeholderUpdate(update) };
});

// ---------- Write actions: preview first, write only with the echoed code ----------

const CONFIRM_INSTRUCTION =
  'Nothing has changed yet. Show the user the summary (and the comment text, if any) and ask them to confirm. ' +
  'Only if they clearly say yes, call this action again with the same inputs plus this confirmationCode.';

/**
 * The shared handshake. Without the plan's code it only returns the preview;
 * with it, it runs `write` once and reports what changed. A stale code (the
 * content changed since the preview) gets a fresh preview, never a write.
 */
async function confirmThenWrite(plan: PlanResult, code: unknown, write: () => Promise<void>) {
  if (!plan.ok) return { status: 'invalid' as const, reason: plan.reason };
  const { change } = plan;
  const preview = {
    issueKey: change.issueKey,
    summary: change.summary,
    label: change.label,
    comment: change.text,
    sprint: change.sprintName,
  };
  if (!isConfirmed(change, code)) {
    const stale = typeof code === 'string' && code.trim() !== '';
    return {
      status: 'needs_confirmation' as const,
      ...preview,
      confirmationCode: change.confirmationCode,
      instruction: stale
        ? `The change differs from the one previewed, so it needs a new confirmation. ${CONFIRM_INSTRUCTION}`
        : CONFIRM_INSTRUCTION,
    };
  }
  await write();
  // Kind and key only: no comment text or people in the logs.
  console.log(`Rovo write ${change.kind} ${change.issueKey}: done`);
  return { status: 'done' as const, ...preview };
}

/** Adds the project's blocked label to one issue (after confirmation). */
export const flagBlockedAction = (payload: ActionPayload) => guarded(async () => {
  const issueKey = normalizeIssueKey(payload.issueKey);
  // The label comes from the issue's own project setup, so read that first.
  const labels = issueKey ? (await getRaceConfig(projectKeyOf(issueKey))).blockedLabels : [];
  const plan = planFlagBlocked(payload.issueKey, labels);
  return confirmThenWrite(plan, payload.confirmationCode, async () => {
    if (plan.ok) await addIssueLabel(plan.change.issueKey, plan.change.label!);
  });
});

/** Posts a comment on one issue as the user (after confirmation). */
export const commentAction = (payload: ActionPayload) => guarded(async () => {
  const plan = planComment(payload.issueKey, payload.comment);
  return confirmThenWrite(plan, payload.confirmationCode, async () => {
    if (plan.ok) await addIssueComment(plan.change.issueKey, toAdf(plan.change.text!));
  });
});

/** Moves one issue into the project's next (not yet started) sprint, after confirmation. */
export const moveToNextSprintAction = (payload: ActionPayload) => guarded(async () => {
  const issueKey = normalizeIssueKey(payload.issueKey);
  // Looked up again on the confirming call: if the next sprint changed, the code won't match.
  const next = issueKey ? await fetchNextSprint(projectKeyOf(issueKey)) : null;
  const plan = planMoveToNextSprint(payload.issueKey, next);
  return confirmThenWrite(plan, payload.confirmationCode, async () => {
    if (plan.ok) await moveIssueToSprint(plan.change.sprintId!, plan.change.issueKey);
  });
});
