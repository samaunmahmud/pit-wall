import { kvs } from '@forge/kvs';
import { defaultRaceConfig } from '../domain/config';
import { isProjectKey, withTrackedProject } from '../domain/tracking';
import type { CarTelemetry, RaceConfig } from '../domain/types';

export type { RaceConfig };

/**
 * Daily telemetry snapshots, so we can draw trends ("tyre wear rising for 3 days")
 * and later calibrate forecasts against what actually happened.
 */

export interface Snapshot {
  date: string; // YYYY-MM-DD
  projectKey: string;
  cars: CarTelemetry[];
  remaining: number;
  doneThisWeek: number;
}

const snapKey = (projectKey: string, date: string) => `snap:${projectKey}:${date}`;
const configKey = (projectKey: string) => `config:${projectKey}`;
const TRACKED = 'tracked-projects';

export async function saveSnapshot(s: Snapshot): Promise<void> {
  await kvs.set(snapKey(s.projectKey, s.date), s);
}

export async function getSnapshot(projectKey: string, date: string): Promise<Snapshot | undefined> {
  return (await kvs.get(snapKey(projectKey, date))) as Snapshot | undefined;
}

export async function getRaceConfig(projectKey: string): Promise<RaceConfig> {
  const stored = (await kvs.get(configKey(projectKey))) as RaceConfig | undefined;
  return stored ?? defaultRaceConfig(projectKey);
}

export async function saveRaceConfig(config: RaceConfig): Promise<void> {
  await kvs.set(configKey(config.projectKey), config);
  await trackProject(config.projectKey);
}

/**
 * Adds the project to the daily snapshot list. Costs one read when it is
 * already tracked, so it is safe to call on every page open.
 */
export async function trackProject(projectKey: string): Promise<void> {
  const next = withTrackedProject(await kvs.get(TRACKED), projectKey);
  if (next) await kvs.set(TRACKED, next);
}

export async function getTrackedProjects(): Promise<string[]> {
  const stored = await kvs.get(TRACKED);
  return Array.isArray(stored) ? stored.filter(isProjectKey) : [];
}
