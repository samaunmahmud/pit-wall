import { kvs } from '@forge/kvs';
import type { CarTelemetry } from '../domain/types';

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

export interface RaceConfig {
  projectKey: string;
  raceStart: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  throughputWeeks: number;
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
  if (stored) return stored;
  const today = new Date();
  const start = new Date(today.getTime() - 28 * 86_400_000);
  const target = new Date(today.getTime() + 42 * 86_400_000);
  return {
    projectKey,
    raceStart: start.toISOString().slice(0, 10),
    targetDate: target.toISOString().slice(0, 10),
    throughputWeeks: 12,
  };
}

export async function saveRaceConfig(config: RaceConfig): Promise<void> {
  await kvs.set(configKey(config.projectKey), config);
  const tracked = ((await kvs.get(TRACKED)) as string[] | undefined) ?? [];
  if (!tracked.includes(config.projectKey)) await kvs.set(TRACKED, [...tracked, config.projectKey]);
}

export async function getTrackedProjects(): Promise<string[]> {
  return ((await kvs.get(TRACKED)) as string[] | undefined) ?? [];
}
