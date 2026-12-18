import Resolver from '@forge/resolver';
import { ensureRaceConfig, hasErrors, mergeRaceConfig, resolveRaceStart, validateRaceConfig } from '../domain/config';
import type { Failure, Result } from '../domain/failure';
import type { RaceConfig } from '../domain/types';
import { JiraRequestError, fetchEpics, fetchFirstCreated } from '../jira/client';
import { fetchRaceContext, teamworkGraphEnabled } from '../graph/teamworkGraph';
import type { RaceContext } from '../domain/context';
import { writeRaceReport } from '../llm/raceEngineer';
import { findRaceStrategy, getHistory, getRaceState, isDemo, runStrategy } from '../raceService';
import { boxEpic, undoBox } from '../changes';
import { getStoredRaceConfig, saveRaceConfig, setDemoMode, trackProject } from '../storage/snapshots';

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

/** The project's setup as stored; on a project's first visit, the default is worked out and stored once. */
async function storedOrInitialConfig(projectKey: string): Promise<RaceConfig> {
  const stored = await getStoredRaceConfig(projectKey);
  if (stored) return ensureRaceConfig(stored, projectKey, []).config;
  const first = await fetchFirstCreated(projectKey);
  const { config } = ensureRaceConfig(undefined, projectKey, first ? [first] : []);
  await saveRaceConfig(config);
  return config;
}

define('getConfig', async ({ payload, context }) => {
  return storedOrInitialConfig(projectKeyFrom(context, payload));
});

define('saveConfig', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context, payload);
  const config = await withRaceStart(mergeRaceConfig(await storedOrInitialConfig(projectKey), payload?.config));
  const errors = validateRaceConfig(config);
  if (hasErrors(errors)) throw new InvalidInputError(Object.values(errors).join(' '));
  await saveRaceConfig(config);
  return config;
});

/**
 * Teamwork Graph context for the release's epics. Behind the PIT_WALL_TWG flag,
 * as the user (never from a trigger), live projects only; off or failing means
 * `available: false` and the wall simply shows no context.
 */
define('getContext', async ({ payload, context }): Promise<RaceContext> => {
  const projectKey = projectKeyFrom(context, payload);
  if (!teamworkGraphEnabled() || (await isDemo(projectKey))) return { available: false, epics: [] };
  return fetchRaceContext(projectKey, context?.cloudId, await fetchEpics(projectKey));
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
