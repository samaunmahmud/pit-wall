import { kvs } from '@forge/kvs';
import { normalizeRaceConfig } from '../domain/config';
import { isProjectKey, withTrackedProject } from '../domain/tracking';
import { trendWindow } from '../domain/trends';
import type { RaceConfig, TelemetrySnapshot } from '../domain/types';

export type { RaceConfig };
export type Snapshot = TelemetrySnapshot;

/**
 * Daily telemetry snapshots, so we can draw trends ("tyre wear rising for 3 days")
 * and later calibrate forecasts against what actually happened.
 */

const snapKey = (projectKey: string, date: string) => `snap:${projectKey}:${date}`;
const configKey = (projectKey: string) => `config:${projectKey}`;
const TRACKED = 'tracked-projects';
const demoKey = (projectKey: string) => `demo:${projectKey}`;

export async function saveSnapshot(s: Snapshot): Promise<void> {
  await kvs.set(snapKey(s.projectKey, s.date), s);
}

export async function getSnapshot(projectKey: string, date: string): Promise<Snapshot | undefined> {
  return (await kvs.get(snapKey(projectKey, date))) as Snapshot | undefined;
}

/** Snapshots stored for the trend window ending today; days with none are skipped. */
export async function getRecentSnapshots(projectKey: string, now: Date = new Date()): Promise<Snapshot[]> {
  const found = await Promise.all(trendWindow(now).map((date) => getSnapshot(projectKey, date)));
  return found.filter((s): s is Snapshot => !!s && Array.isArray(s.cars));
}

export async function getRaceConfig(projectKey: string): Promise<RaceConfig> {
  return normalizeRaceConfig(await kvs.get(configKey(projectKey)), projectKey);
}

/** The setup exactly as stored (undefined when the project has none yet), for ensureRaceConfig. */
export async function getStoredRaceConfig(projectKey: string): Promise<unknown> {
  return kvs.get(configKey(projectKey));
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

/** Demo mode for a project: the pit wall and the race engineer show the built-in demo race. */
export async function getDemoMode(projectKey: string): Promise<boolean> {
  return (await kvs.get(demoKey(projectKey))) === true;
}

export async function setDemoMode(projectKey: string, on: boolean): Promise<void> {
  if (on) await kvs.set(demoKey(projectKey), true);
  else await kvs.delete(demoKey(projectKey));
}
