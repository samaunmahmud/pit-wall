import type { QualifyingView } from './qualifying';

/**
 * Core domain types. Pure data — no Forge imports here, so the domain
 * layer can be unit-tested and shared with the UI.
 */

export type StatusCategory = 'todo' | 'in_progress' | 'done';

export interface WorkItem {
  key: string;
  summary: string;
  epicKey: string | null;
  statusCategory: StatusCategory;
  statusName: string;
  created: string; // ISO
  resolved: string | null; // ISO
  /** When the item entered a blocked state, if currently blocked. */
  blockedSince: string | null;
  reopenCount: number;
  /** Opaque team-member id. Never displayed with rankings. */
  assigneeId: string | null;
}

export interface Epic {
  key: string;
  summary: string;
  /** Jira's numeric issue id, for Teamwork Graph ARIs. Optional: mock and demo epics have none. */
  id?: string;
}

/** One "car" on track = one epic, with its live telemetry. */
export interface CarTelemetry {
  epicKey: string;
  name: string;
  total: number;
  done: number;
  inProgress: number;
  /** 0..1 share of the epic completed. Drives position on track. */
  progress: number;
  /** Throughput relative to what's needed to finish on time. 1 = on pace. */
  pace: number;
  /** 0..100 — blockers, reopens and scope churn. */
  tyreWear: number;
  /** 0..100 — WIP pressure and work concentration (team-level). */
  engineTemp: number;
  blockers: number;
  oldestBlockerDays: number;
  addedSinceStart: number;
  /** Times this epic's items were reopened. Optional: snapshots saved before it existed lack it. */
  reopens?: number;
  state: 'green' | 'amber' | 'red';
}

/** One stored day of telemetry, written by the daily snapshot trigger. */
export interface TelemetrySnapshot {
  date: string; // YYYY-MM-DD (UTC)
  projectKey: string;
  cars: CarTelemetry[];
  remaining: number;
  doneThisWeek: number;
}

export interface ForecastInput {
  /** Items completed per week, oldest first. */
  weeklyThroughput: number[];
  remaining: number;
  /** Expected new items per week (scope creep). Default 0. */
  weeklyScopeGrowth?: number;
  trials?: number;
  maxWeeks?: number;
  seed?: number;
  /** Multiplier on throughput, e.g. 1.2 for +20% capacity. */
  capacityFactor?: number;
}

export interface ForecastResult {
  trials: number;
  /** Weeks to finish at each percentile. */
  p50Weeks: number;
  p85Weeks: number;
  p95Weeks: number;
  /** Days to finish at each percentile: the finishing week resolved to the day its last items needed. */
  p50Days: number;
  p85Days: number;
  p95Days: number;
  /** Histogram: weeks -> count of trials finishing in that week (the hero chart's bars). */
  histogram: Record<number, number>;
  /** Days -> count of trials finishing that day; on-time % and the percentile dates use this. */
  dayHistogram: Record<number, number>;
  /** Share of trials that never finished within maxWeeks. */
  dnfRate: number;
  /** Weeks simulated before a trial counts as never finishing. */
  horizonWeeks: number;
  /** The inputs behind the result, so "no finish in sight" can say why. */
  meanWeeklyThroughput: number;
  weeklyScopeGrowth: number;
}

export interface DatedForecast extends ForecastResult {
  startDate: string;
  /**
   * Finish dates at each percentile, or null when that share of races never
   * finished inside the horizon. Null is never shown as a date: the horizon is
   * a simulation limit, not a finish.
   */
  p50Date: string | null;
  p85Date: string | null;
  p95Date: string | null;
  /** False when more than half the races never finish: show "no finish in sight", not dates. */
  finishInSight: boolean;
  targetDate?: string;
  /** 0..1 probability of finishing on or before targetDate. */
  onTimeProbability?: number;
}

export type RadioPriority = 'info' | 'warning' | 'box';

export interface RadioCall {
  id: string;
  priority: RadioPriority;
  message: string;
  epicKey?: string;
  createdAt: string;
}

export type RaceNoticeCode = 'no_epics' | 'no_work' | 'no_history' | 'thin_history' | 'chequered_flag' | 'unlinked_work' | 'partial_data';

/** Why the race view is empty or less trustworthy than usual. See domain/readiness.ts. */
export interface RaceNotice {
  code: RaceNoticeCode;
  /** blocking = nothing to show; warning = shown but caveated; info = context only. */
  severity: 'blocking' | 'warning' | 'info';
  title: string;
  detail: string;
}

export interface RaceState {
  projectKey: string;
  generatedAt: string;
  cars: CarTelemetry[];
  forecast: DatedForecast;
  radio: RadioCall[];
  notices: RaceNotice[];
  /** Short-term commitment check (domain/qualifying); null when nothing is committed. */
  qualifying: QualifyingView | null;
  /** Days gained per epic if boxed alone; empty without a reliable forecast. */
  cutGains: CutGain[];
  /** The plan line the ghost car drives. Optional so older payloads still parse. */
  plan?: RacePlan;
  source: 'live' | 'mock' | 'demo';
}

/** Where an on-plan epic would be by now: a straight line from race start to target. */
export interface RacePlan {
  raceStart: string;
  targetDate: string;
  /** The target is Pit Wall's default, not one someone chose in race setup. Optional so older payloads still parse. */
  targetAuto?: boolean;
  /** 0.01..1 share of the race gone (domain/telemetry raceElapsedShare). */
  elapsed: number;
}

/** Per-project race setup, edited in the settings panel and stored in KVS. */
export interface RaceConfig {
  projectKey: string;
  raceStart: string; // YYYY-MM-DD
  /**
   * True until someone picks a start date. The automatic start (domain/config
   * autoRaceStart) is worked out once, when the setup is first stored, and again
   * only when race setup is saved: it never moves on its own.
   */
  raceStartAuto: boolean;
  targetDate: string; // YYYY-MM-DD
  /** True while the target is Pit Wall's default (stored once, never rolling) rather than one someone chose. */
  targetAuto: boolean;
  /** How many recent weeks of throughput feed the forecast. */
  throughputWeeks: number;
  /** Status-name fragments that mean blocked (see domain/blocked). */
  blockedStatuses: string[];
  /** Labels that mean blocked. */
  blockedLabels: string[];
  /** Qualifying fallback when the board has no active sprint: items committed (null = off)... */
  commitmentItems: number | null;
  /** ...over this many days from today. */
  commitmentDays: number;
}

export interface StrategyScenario {
  cutEpics?: string[];
  capacityChangePct?: number;
}

/** What boxing (cutting) one epic would buy: P85 days earlier, from domain/strategy epicCutGains. */
export interface CutGain {
  epicKey: string;
  openItems: number;
  daysGainedP85: number;
  /** When the race has no P85 finish in sight: cutting this epic alone brings one back. */
  restoresFinish?: true;
}

export interface StrategyResult {
  baseline: DatedForecast;
  scenario: DatedForecast;
  /** Positive = scenario finishes earlier (P85, in days). Null when either side has no P85 date. */
  daysSavedP85: number | null;
  description: string;
}
