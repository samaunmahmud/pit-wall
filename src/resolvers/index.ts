import Resolver from '@forge/resolver';
import { writeRaceReport } from '../llm/raceEngineer';
import { getRaceState, runStrategy } from '../raceService';
import { getRaceConfig, saveRaceConfig, type RaceConfig } from '../storage/snapshots';

const resolver = new Resolver();

function projectKeyFrom(context: any, payload: any): string {
  const key = payload?.projectKey ?? context?.extension?.project?.key;
  if (!key) throw new Error('No project key in context or payload');
  return key;
}

resolver.define('getRaceState', async ({ payload, context }) => {
  return getRaceState(projectKeyFrom(context, payload));
});

resolver.define('simulate', async ({ payload, context }) => {
  return runStrategy(projectKeyFrom(context, payload), {
    cutEpics: payload?.cutEpics ?? [],
    capacityChangePct: payload?.capacityChangePct ?? 0,
  });
});

resolver.define('getConfig', async ({ payload, context }) => {
  return getRaceConfig(projectKeyFrom(context, payload));
});

resolver.define('saveConfig', async ({ payload, context }) => {
  const projectKey = projectKeyFrom(context, payload);
  const config: RaceConfig = { ...(await getRaceConfig(projectKey)), ...payload?.config, projectKey };
  await saveRaceConfig(config);
  return config;
});

resolver.define('raceReport', async ({ payload, context }) => {
  const state = await getRaceState(projectKeyFrom(context, payload));
  const text = await writeRaceReport(state);
  return { text: text ?? state.radio.map((r) => r.message).join('\n') };
});

export const handler = resolver.getDefinitions();
