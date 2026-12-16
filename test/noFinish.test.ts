import { describe, expect, it, vi } from 'vitest';
import { NO_FINISH_VERDICT, addDays, monteCarloForecast, noFinishReason, toDatedForecast } from '../src/domain/forecast';
import { buildGarage } from '../src/domain/garage';
import { buildMockRace, mockStrategyContext } from '../src/domain/mockRace';
import { finishWindow, raceHeadline, shortDate } from '../src/domain/raceStatus';
import { hasReliableForecast } from '../src/domain/readiness';
import { buildStakeholderUpdate, renderStakeholderUpdate } from '../src/domain/stakeholderUpdate';
import { epicCutGains, simulateStrategy } from '../src/domain/strategy';
import type { RaceState } from '../src/domain/types';

/**
 * "No finish in sight": when most simulated races never finish, the horizon the
 * simulation stops at must never be shown as a finish date. This sweeps every
 * surface that talks about the finish: hero, radio (and so the race report
 * fallback and the tower's calls), garage, strategy, stakeholder update, Rovo
 * actions and the facts sent to the LLM.
 */

const NOW = new Date('2026-12-02T16:00:00Z');
const state = buildMockRace(NOW, undefined, 'no_finish');

// The horizon is 104 weeks; the cap a DNF race "finishes" at is week 105.
const HORIZON_DAYS = 104 * 7;
const capIso = addDays(NOW.toISOString(), 105 * 7);

/** Any date in the text at or past the horizon: ISO, or the UI's "6 Dec 2028" form. */
function farDates(text: string): string[] {
  const limit = NOW.getTime() + HORIZON_DAYS * 86_400_000;
  const iso = [...text.matchAll(/\b(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]!);
  const months = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
  const short = [...text.matchAll(new RegExp(`\\b(\\d{1,2}) (${months}) (\\d{4})\\b`, 'g'))].map((m) => `${m[3]}-${m[2]}-${m[1]}`);
  const shortIso = short.map((s) => {
    const [y, mon, d] = s.split('-');
    const mi = months.split('|').indexOf(mon!) + 1;
    return `${y}-${String(mi).padStart(2, '0')}-${d!.padStart(2, '0')}`;
  });
  return [...iso, ...shortIso].filter((d) => Date.parse(d) >= limit);
}

function expectNoCapDate(surface: string, text: string) {
  expect(farDates(text), `${surface} shows a date at or past the horizon`).toEqual([]);
  expect(text, surface).not.toContain(capIso);
  expect(text, surface).not.toContain(shortDate(capIso, NOW.toISOString()));
}

describe('no finish in sight: the forecast itself', () => {
  it('the mock scenario really never finishes, and the forecast says so instead of dating the horizon', () => {
    const f = state.forecast;
    expect(f.dnfRate).toBeGreaterThan(0.5);
    expect(f.finishInSight).toBe(false);
    expect(f.p50Date).toBeNull();
    expect(f.p85Date).toBeNull();
    expect(f.p95Date).toBeNull();
    expect(hasReliableForecast(state.notices)).toBe(true);
  });

  it('dates the percentiles that finish and nulls only the ones past the horizon', () => {
    // Exactly 20% of races finish at week 2 and the rest never do... pick inputs that split.
    const r = monteCarloForecast({ weeklyThroughput: [0, 0, 0, 10], remaining: 10, maxWeeks: 3, trials: 2000 });
    const d = toDatedForecast(r, NOW.toISOString(), '2027-01-13');
    expect(d.dnfRate).toBeGreaterThan(0.15);
    expect(d.p50Date).not.toBeNull();
    expect(d.p95Date).toBeNull();
  });

  it('explains why in one line, from the simulation inputs', () => {
    expect(noFinishReason({ meanWeeklyThroughput: 10.25, weeklyScopeGrowth: 17.25, horizonWeeks: 104 })).toBe(
      '≈17 items added a week vs ≈10 finished.',
    );
    expect(noFinishReason({ meanWeeklyThroughput: 0.4, weeklyScopeGrowth: 0.1, horizonWeeks: 104 })).toBe(
      '≈0.4 finished a week vs ≈0.1 added: the remaining work outlasts the 2-year forecast horizon.',
    );
    expect(noFinishReason({ meanWeeklyThroughput: 0, weeklyScopeGrowth: 0, horizonWeeks: 104 })).toMatch(/no pace/);
  });
});

describe('no finish in sight: every surface', () => {
  const now = NOW.toISOString();

  it('hero: says so, gives the reason, suggests a strategy call, and has no slip', () => {
    const head = raceHeadline(state.forecast, true, now, 2);
    expect(head.verdict).toBe(NO_FINISH_VERDICT);
    expect(head.detail).toContain(noFinishReason(state.forecast));
    expect(head.detail).toMatch(/strategy call/i);
    expect(head.slipDays).toBeNull();
    expectNoCapDate('hero', `${head.verdict} ${head.detail}`);
  });

  it('finish window: the chart geometry never stretches to the horizon', () => {
    const w = finishWindow(state.forecast, now);
    expect(w.span).toBeLessThan(104);
  });

  it('radio (the tower calls, the engineer call and the race report fallback)', () => {
    const forecastCall = state.radio.find((r) => r.id === 'radio-forecast');
    expect(forecastCall?.priority).toBe('box');
    expect(forecastCall?.message).toContain(NO_FINISH_VERDICT);
    expectNoCapDate('radio', state.radio.map((r) => r.message).join('\n'));
  });

  it('garage for every epic', () => {
    for (const car of state.cars) {
      const g = buildGarage(car, state.cutGains.find((c) => c.epicKey === car.epicKey), state.plan?.elapsed);
      expectNoCapDate(`garage ${car.epicKey}`, JSON.stringify(g));
    }
  });

  it('cut gains never count days against the horizon', () => {
    expect(state.cutGains.length).toBeGreaterThan(0);
    for (const g of state.cutGains) expect(g.daysGainedP85).toBe(0);
  });

  it('strategy: no days saved against a missing date, and no horizon date either side', () => {
    const ctx = mockStrategyContext(NOW, undefined, 'no_finish');
    const r = simulateStrategy(ctx, { cutEpics: [state.cars[0]!.epicKey] });
    expect(r.baseline.p85Date).toBeNull();
    if (r.scenario.p85Date === null) expect(r.daysSavedP85).toBeNull();
    expectNoCapDate('strategy', JSON.stringify(r));
    const gains = epicCutGains(ctx, state.cars.map((c) => c.epicKey));
    expectNoCapDate('cut gains', JSON.stringify(gains));
  });

  it('stakeholder update: says so in plain words, and asks what to cut instead of moving to a date', () => {
    const u = buildStakeholderUpdate(state);
    const text = renderStakeholderUpdate(u);
    expect(text).toContain(NO_FINISH_VERDICT);
    expect(text).not.toMatch(/likely by/);
    expectNoCapDate('stakeholder update', text);
  });
});

// ---------- Rovo actions and the LLM facts: mocked service, real domain ----------

vi.mock('../src/raceService', () => ({
  getRaceState: async () => state,
  getRiskRadar: async () => state.cars,
  isDemo: async () => false,
  runStrategy: async () => simulateStrategy(mockStrategyContext(NOW, undefined, 'no_finish'), { cutEpics: ['PIT-1'] }),
}));

const sent: string[] = [];
vi.mock('@forge/llm', () => ({
  list: async () => ({ models: [{ model: 'test-model', status: 'active' }] }),
  chat: async (req: { messages: { content: string }[] }) => {
    sent.push(req.messages.map((m) => m.content).join('\n'));
    return { choices: [{ message: { content: 'ok' } }] };
  },
}));

describe('no finish in sight: Rovo and the race report', () => {
  it('forecast-release returns null dates, the flag and the reason, never the horizon', async () => {
    const { forecastAction } = await import('../src/actions/rovoActions');
    const out = (await forecastAction({ projectKey: 'PIT' })) as Record<string, unknown>;
    expect(out).toMatchObject({ p50: null, p85: null, p95: null, finishInSight: false });
    expect(String(out.noFinishReason)).toContain(NO_FINISH_VERDICT);
    expectNoCapDate('forecast-release', JSON.stringify(out));
  });

  it('simulate-strategy and draft-update', async () => {
    const { simulateAction, draftUpdateAction } = await import('../src/actions/rovoActions');
    const sim = (await simulateAction({ projectKey: 'PIT', cutEpics: 'PIT-1' })) as Record<string, unknown>;
    expect(sim.baselineP85).toBeNull();
    expect(sim.baselineFinishInSight).toBe(false);
    expectNoCapDate('simulate-strategy', JSON.stringify(sim));
    expectNoCapDate('draft-update', JSON.stringify(await draftUpdateAction({ projectKey: 'PIT' })));
  });

  it('the LLM gets null dates, the reason, and an instruction not to invent a date', async () => {
    const { writeRaceReport } = await import('../src/llm/raceEngineer');
    await writeRaceReport(state as RaceState);
    const prompt = sent.join('\n');
    expect(prompt).toContain('"p85":null');
    expect(prompt).toContain(NO_FINISH_VERDICT);
    expect(prompt).toMatch(/never invent a date/);
    expectNoCapDate('LLM facts', prompt);
  });
});
