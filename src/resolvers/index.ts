import Resolver from '@forge/resolver';
import { hasErrors, mergeRaceConfig, resolveRaceStart, validateRaceConfig } from '../domain/config';
import type { Failure, Result } from '../domain/failure';
import type { RaceConfig } from '../domain/types';
import { JiraRequestError, fetchFirstCreated } from '../jira/client';
import { writeRaceReport } from '../llm/raceEngineer';
import { findRaceStrategy, getHistory, getRaceState, runStrategy } from '../raceService';
import { boxEpic, undoBox } from '../changes';
import { getRaceConfig, saveRaceConfig, setDemoMode, trackProject } from '../storage/snapshots';

const resolver = new Resolver();

/** Thrown for bad input from the UI; reported back as invalid_input with its message. */
class InvalidInputError extends Error {}

function toFailure(err: unknown): Failure {
  if (err instanceof JiraRequestError) return { code: err.code, message: err.message };
  if (err instanceof InvalidInputError) return { code: 'invalid_input', message: err.message };
  return { code: 'unknown', message: err instanceof Error ? err.message : String(err) };
}

/**
 * Every resolver returns a Result rather than throwing: invoke() turns a thrown
 * error into a generic message, and the UI needs the code to show the right state.
 */
function define<T>(key: string, fn: (req: { payload: any; context: any }) => Promise<T>) {
  resolver.define(key, async (req): Promise<Result<T>> => {
    try {
      return { ok: true, data: await fn(req) };
    } catch (err) {
      const failure = toFailure(err);
      console.error(`Resolver ${key} failed [${failure.code}]`, err);
      return { ok: false, failure };
    }
  });
}

/** The Jira project the page is open in wins; payload is only a fallback (e.g. local tooling). */
function projectKeyFrom(context: any, payload: any): string {
  const key = context?.extension?.project?.key ?? payload?.projectKey;
  if (!key) throw new InvalidInputError('No project key in context or payload.');
  return key;
}

define('getRaceState', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context, payload);
  const state = await getRaceState(projectKey);
  // Only after a successful load, so a project the user can't see is never tracked.
  // Tracking is housekeeping: a storage hiccup must not cost the user their race view.
  await trackProject(projectKey).catch((err) => console.error(`Tracking ${projectKey} failed`, err));
  return state;
});

/** Daily history for sparklines. The UI joins it with the cars it already has (domain/trends). */
define('getSnapshots', async ({ payload, context }) => {
  return getHistory(projectKeyFrom(context, payload));
});

/** Switch the built-in demo race on or off for this project; returns the new race. */
define('setDemo', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context, payload);
  await setDemoMode(projectKey, payload?.on === true);
  return getRaceState(projectKey);
});

/** Box an epic from its garage drawer: preview without a code, move with it (demo: never writes). */
define('boxEpic', async ({ payload }) => boxEpic(payload?.epicKey, payload?.confirmationCode));

define('undoBox', async ({ payload }) => undoBox(payload?.moves));

define('findStrategy', async ({ payload, context }) => findRaceStrategy(projectKeyFrom(context, payload)));

define('simulate', async ({ payload, context }) => {
  return runStrategy(projectKeyFrom(context, payload), {
    cutEpics: payload?.cutEpics ?? [],
    capacityChangePct: payload?.capacityChangePct ?? 0,
  });
});

/** The stored setup with an automatic race start worked out, so race setup shows the real date. */
async function withRaceStart(config: RaceConfig): Promise<RaceConfig> {
  if (!config.raceStartAuto) return config;
  const first = await fetchFirstCreated(config.projectKey);
  return resolveRaceStart(config, first ? [first] : []);
}

define('getConfig', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context, payload);
  return withRaceStart(await getRaceConfig(projectKey));
});

define('saveConfig', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context, payload);
  const config = await withRaceStart(mergeRaceConfig(await getRaceConfig(projectKey), payload?.config));
  const errors = validateRaceConfig(config);
  if (hasErrors(errors)) throw new InvalidInputError(Object.values(errors).join(' '));
  await saveRaceConfig(config);
  return config;
});

define('raceReport', async ({ payload, context }) => {
  const state = await getRaceState(projectKeyFrom(context, payload));
  const text = await writeRaceReport(state);
  // `source` says whether the model answered, so a fallback is never mistaken for it.
  return text
    ? { text, source: 'llm' as const }
    : { text: state.radio.map((r) => r.message).join('\n'), source: 'fallback' as const };
});

export const handler = resolver.getDefinitions();
