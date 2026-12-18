import { NO_FINISH_VERDICT, finishDateWords, noFinishReason } from './forecast';
import { longDate } from './format';
import { hasReliableForecast } from './readiness';
import { riskScore } from './telemetry';
import type { CarTelemetry, RaceState } from './types';

/**
 * A status update for people outside the team (managers, product, support).
 * Plain business language, no racing jargon, and every number comes from the
 * race state. Team-level only: it never mentions people.
 */

export type DeliveryStatus = 'on_track' | 'at_risk' | 'off_track' | 'no_forecast';

export const STATUS_LABEL: Record<DeliveryStatus, string> = {
  on_track: 'On track',
  at_risk: 'At risk',
  off_track: 'Off track',
  no_forecast: 'No forecast yet',
};

export interface UpdateRisk {
  epic: string;
  severity: 'high' | 'medium';
  concerns: string[];
}

export interface StakeholderUpdate {
  projectKey: string;
  asOf: string; // YYYY-MM-DD
  status: DeliveryStatus;
  headline: string;
  forecast: string[];
  progress: { done: number; total: number; epicsFinished: number; epics: number };
  risks: UpdateRisk[];
  decisions: string[];
  caveats: string[];
}

export const MAX_UPDATE_RISKS = 3;

/** Same bands as the radio and the top bar, so every view agrees. */
export function deliveryStatus(onTime: number | undefined, reliable: boolean): DeliveryStatus {
  if (!reliable || onTime === undefined) return 'no_forecast';
  const pct = Math.round(onTime * 100);
  return pct >= 80 ? 'on_track' : pct >= 50 ? 'at_risk' : 'off_track';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Pace is left out without a reliable forecast: "0% of the rate needed" would mean nothing. */
export function concernsFor(car: CarTelemetry, reliable = true): string[] {
  const out: string[] = [];
  if (car.blockers > 0) {
    out.push(`${plural(car.blockers, 'blocked item')} (oldest ${Math.round(car.oldestBlockerDays)} days)`);
  }
  if (car.addedSinceStart > 0) out.push(`${plural(car.addedSinceStart, 'item')} added since the start`);
  if (reliable && car.pace < 0.85) out.push(`finishing work at ${Math.round(car.pace * 100)}% of the rate needed`);
  if (car.engineTemp >= 55) out.push('a lot of work in progress at once');
  return out;
}

export function buildStakeholderUpdate(state: RaceState): StakeholderUpdate {
  const f = state.forecast;
  const reliable = hasReliableForecast(state.notices);
  const status = deliveryStatus(f.onTimeProbability, reliable);
  const pct = Math.round((f.onTimeProbability ?? 0) * 100);

  const done = state.cars.reduce((s, c) => s + c.done, 0);
  const total = state.cars.reduce((s, c) => s + c.total, 0);
  const epicsFinished = state.cars.filter((c) => c.total > 0 && c.done === c.total).length;

  const risks: UpdateRisk[] = [...state.cars]
    .filter((c) => c.state !== 'green')
    .sort((a, b) => riskScore(b) - riskScore(a) || a.epicKey.localeCompare(b.epicKey))
    .slice(0, MAX_UPDATE_RISKS)
    .map((c) => {
      const concerns = concernsFor(c, reliable);
      return {
        epic: `${c.epicKey} ${c.name}`,
        severity: c.state === 'red' ? 'high' : 'medium',
        concerns: concerns.length ? concerns : ['trending the wrong way'],
      };
    });

  const target = f.targetDate ? longDate(f.targetDate) : null;
  const headline =
    status === 'no_forecast'
      ? `Not enough completed work yet to forecast a finish date${target ? ` for ${target}` : ''}.`
      : target
        ? `${pct}% chance of finishing by ${target}.`
        : `Likely finish ${finishDateWords(f.p85Date, f)} (85% confidence).`;
  // Plain business language: the racing phrase "at this pace" reads fine to anyone.
  const noFinish = reliable && !f.finishInSight;

  const forecast = noFinish
    ? [`${NO_FINISH_VERDICT}. ${noFinishReason(f)}`, `Based on ${f.trials.toLocaleString('en-GB')} simulations of the team's recent completion rate.`]
    : reliable
    ? [
        `50% likely by ${finishDateWords(f.p50Date, f)}`,
        `85% likely by ${finishDateWords(f.p85Date, f)}`,
        `95% likely by ${finishDateWords(f.p95Date, f)}`,
        `Based on ${f.trials.toLocaleString('en-GB')} simulations of the team's recent completion rate.`,
      ]
    : [];

  const decisions: string[] = [];
  const high = risks.filter((r) => r.severity === 'high');
  if (status === 'off_track' || status === 'at_risk') {
    if (high.length) {
      const them = high.length === 1 ? 'it' : 'them';
      decisions.push(`Review scope on ${high.map((r) => r.epic).join(', ')}: cutting or deferring ${them} is the quickest way to recover the date.`);
    }
    if (target && f.p85Date) decisions.push(`Agree whether ${target} still holds or should move towards ${longDate(f.p85Date)}.`);
    else if (target) decisions.push(`Agree what to cut or add so that ${target}, or any date, becomes reachable.`);
  }
  if (risks.some((r) => r.concerns.some((c) => c.includes('blocked')))) {
    decisions.push('Help clear the oldest blocked items.');
  }

  const caveats = state.notices
    .filter((n) => n.severity !== 'info' && n.code !== 'no_history')
    .map((n) => `${n.title}: ${n.detail}`);

  return {
    projectKey: state.projectKey,
    asOf: longDate(state.generatedAt),
    status,
    headline,
    forecast,
    progress: { done, total, epicsFinished, epics: state.cars.length },
    risks,
    decisions,
    caveats,
  };
}

/** Plain text, ready to paste into email, Slack or a Confluence page. */
export function renderStakeholderUpdate(u: StakeholderUpdate): string {
  const lines = [
    `${u.projectKey} delivery update, ${u.asOf}`,
    '',
    `Status: ${STATUS_LABEL[u.status]}`,
    u.headline,
  ];
  if (u.forecast.length) lines.push('', 'Forecast', ...u.forecast.map((l) => `- ${l}`));
  lines.push(
    '',
    'Progress',
    `- ${u.progress.done} of ${u.progress.total} items done (${u.progress.total ? Math.round((u.progress.done / u.progress.total) * 100) : 0}%)`,
    `- ${u.progress.epicsFinished} of ${plural(u.progress.epics, 'epic')} finished`,
  );
  lines.push('', 'Risks');
  if (u.risks.length) {
    for (const r of u.risks) lines.push(`- ${r.epic} (${r.severity}): ${r.concerns.join('; ')}`);
  } else {
    lines.push('- No epics flagged.');
  }
  if (u.decisions.length) lines.push('', 'Decisions needed', ...u.decisions.map((d) => `- ${d}`));
  if (u.caveats.length) lines.push('', 'Notes', ...u.caveats.map((c) => `- ${c}`));
  return lines.join('\n');
}
