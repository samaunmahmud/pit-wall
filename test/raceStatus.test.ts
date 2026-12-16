import { describe, expect, it } from 'vitest';
import { daysBetween, finishOdds, finishWindow, oddsWords, gapWords, mostUrgentCall, raceHeadline, radioFeed, shortDate } from '../src/domain/raceStatus';
import { FORECAST_CALL_ID } from '../src/domain/radio';
import { gaugeLevel, TELEMETRY_LIMITS } from '../src/domain/telemetry';
import type { DatedForecast, RadioCall } from '../src/domain/types';

const NOW = '2026-11-14T10:00:00.000Z';

const forecast = (over: Partial<DatedForecast> = {}): DatedForecast => ({
  trials: 10000,
  p50Weeks: 6,
  p85Weeks: 9,
  p95Weeks: 11,
  p50Days: 42,
  p85Days: 63,
  p95Days: 77,
  histogram: {},
  dayHistogram: {},
  dnfRate: 0,
  startDate: '2026-11-14',
  p50Date: '2027-01-02',
  p85Date: '2027-01-16',
  p95Date: '2027-01-30',
  finishInSight: true,
  horizonWeeks: 104,
  meanWeeklyThroughput: 5,
  weeklyScopeGrowth: 1,
  targetDate: '2026-12-19',
  onTimeProbability: 0.1,
  ...over,
});

const call = (priority: RadioCall['priority'], epicKey?: string, id = `${priority}-${epicKey}`): RadioCall => ({
  id,
  priority,
  epicKey,
  message: id,
  createdAt: NOW,
});

describe('shortDate', () => {
  it('drops the year when it matches the reference', () => {
    expect(shortDate('2026-12-19', NOW)).toBe('19 Dec');
  });
  it('keeps the year when it differs', () => {
    expect(shortDate('2027-01-16', NOW)).toBe('16 Jan 2027');
  });
  it('passes through anything it cannot parse', () => {
    expect(shortDate('soon', NOW)).toBe('soon');
  });
});

describe('daysBetween', () => {
  it('counts calendar days across a year end', () => {
    expect(daysBetween('2026-12-19', '2027-01-16')).toBe(28);
    expect(daysBetween('2027-01-16', '2026-12-19')).toBe(-28);
  });
});

describe('mostUrgentCall', () => {
  it('is null for a quiet radio', () => {
    expect(mostUrgentCall([])).toBeNull();
  });
  it('prefers a box call about an epic over the general forecast call', () => {
    const general = call('box', undefined, 'general');
    const epic = call('box', 'PIT-4');
    expect(mostUrgentCall([general, epic, call('box', 'PIT-3')])).toBe(epic);
  });
  it('ranks priority above specificity', () => {
    const box = call('box');
    expect(mostUrgentCall([call('warning', 'PIT-1'), box])).toBe(box);
  });
  it('keeps feed order for equal calls', () => {
    const first = call('warning', 'PIT-1');
    expect(mostUrgentCall([first, call('warning', 'PIT-2')])).toBe(first);
  });
});

describe('raceHeadline', () => {
  it('says box box below 50% and measures the slip from target to P85', () => {
    const h = raceHeadline(forecast(), true, NOW);
    expect(h).toMatchObject({ status: 'off_track', pct: 10, slipDays: 28 });
    expect(h.verdict).toBe('Likely finish 16 Jan 2027 — 4 weeks after target');
    expect(h.detail).toBe('85% of 10,000 simulated races finish by 16 Jan 2027.');
  });
  it('names how many epics are dragging a late date, and only a late one', () => {
    expect(raceHeadline(forecast(), true, NOW, 2).detail).toMatch(/Two epics are dragging the date\.$/);
    expect(raceHeadline(forecast(), true, NOW, 1).detail).toMatch(/One epic is dragging the date\.$/);
    expect(raceHeadline(forecast({ onTimeProbability: 0.9, p85Date: '2026-12-18' }), true, NOW, 2).detail).not.toMatch(/dragging/);
  });
  it('uses the shared 80/50 bands', () => {
    expect(raceHeadline(forecast({ onTimeProbability: 0.5 }), true, NOW).status).toBe('at_risk');
    expect(raceHeadline(forecast({ onTimeProbability: 0.8 }), true, NOW).status).toBe('on_track');
  });
  it('reports days to spare when the P85 finish is early', () => {
    const h = raceHeadline(forecast({ onTimeProbability: 0.9, p85Date: '2026-12-18' }), true, NOW);
    expect(h.verdict).toBe('Likely finish 18 Dec — 1 day to spare');
  });
  it('shows no odds without a reliable forecast', () => {
    expect(raceHeadline(forecast(), false, NOW)).toMatchObject({ status: 'no_forecast', pct: null, slipDays: null });
  });
  it('asks for a target date when there is none', () => {
    const h = raceHeadline(forecast({ targetDate: undefined, onTimeProbability: undefined }), true, NOW);
    expect(h.pct).toBeNull();
    expect(h.detail).toMatch(/target date/);
  });
});

describe('gapWords', () => {
  it('counts days under two weeks and rounds to weeks after', () => {
    expect(gapWords(1)).toBe('1 day');
    expect(gapWords(-13)).toBe('13 days');
    expect(gapWords(14)).toBe('2 weeks');
    expect(gapWords(31)).toBe('4 weeks');
  });
});

describe('finishWindow', () => {
  const f = forecast({ histogram: { 3: 60, 4: 900, 5: 4000, 6: 3000, 9: 2000, 12: 30, 13: 0 }, p50Weeks: 5, p85Weeks: 9, p95Weeks: 9 });
  it('draws one bar per week with races, scaled to the tallest', () => {
    const w = finishWindow(f, NOW);
    expect(w.bars.map((b) => b.week)).toEqual([3, 4, 5, 6, 9, 12]);
    expect(w.bars.find((b) => b.week === 5)!.height).toBe(1);
    expect(w.bars.find((b) => b.week === 12)!.tail).toBe(true);
    expect(w.bars.find((b) => b.week === 3)!.tail).toBe(false);
  });
  it('colours bars after the target week as late, using the on-time cut', () => {
    // 35 days to the target = week 5 still on time.
    const w = finishWindow(f, NOW);
    expect(w.bars.filter((b) => !b.late).map((b) => b.week)).toEqual([3, 4, 5]);
    expect(w.marks.target).toBe(5);
  });
  it('puts the percentiles on the same week axis, with room after the last bar', () => {
    const w = finishWindow(f, NOW);
    expect(w.marks).toMatchObject({ p50: 5, p85: 9, p95: 9 });
    expect(w.span).toBe(14);
  });
  it('has no target mark or late bars without a target', () => {
    const w = finishWindow(forecast({ ...f, targetDate: undefined }), NOW);
    expect(w.marks.target).toBeUndefined();
    expect(w.bars.some((b) => b.late)).toBe(false);
  });
});

describe('gaugeLevel', () => {
  it('uses the same limits as the car state', () => {
    expect(gaugeLevel(TELEMETRY_LIMITS.engineTemp.watch - 1, TELEMETRY_LIMITS.engineTemp)).toBe('green');
    expect(gaugeLevel(TELEMETRY_LIMITS.engineTemp.watch, TELEMETRY_LIMITS.engineTemp)).toBe('amber');
    expect(gaugeLevel(TELEMETRY_LIMITS.tyreWear.box, TELEMETRY_LIMITS.tyreWear)).toBe('red');
  });
});

describe('finishWindow with unfinished races', () => {
  it('does not stretch the axis to the simulation cap', () => {
    const w = finishWindow(forecast({ histogram: { 4: 5000, 6: 3000 }, p50Weeks: 4, p85Weeks: 105, p95Weeks: 105 }), NOW);
    expect(w.span).toBe(9);
    expect(w.marks.p95).toBe(7);
  });
});

describe('finishWindow with a long tail', () => {
  it('stops the axis a few weeks after P95', () => {
    const histogram: Record<number, number> = { 3: 5000, 5: 3000, 8: 1500 };
    for (let w = 9; w < 60; w++) histogram[w] = 10;
    const w = finishWindow(forecast({ histogram, p50Weeks: 3, p85Weeks: 5, p95Weeks: 8 }), NOW);
    expect(Math.max(...w.bars.map((b) => b.week))).toBe(12);
    expect(w.span).toBe(14);
  });
});

describe('radioFeed', () => {
  it('drops the engineer\'s call and the forecast call the hero already shows', () => {
    const forecastCall = call('box', undefined, FORECAST_CALL_ID);
    const pit4 = call('box', 'PIT-4');
    const pit3 = call('box', 'PIT-3');
    const watch = call('warning', 'PIT-5');
    expect(radioFeed([forecastCall, pit4, pit3, watch])).toEqual([pit3, watch]);
  });
  it('keeps a sprint call without an epic', () => {
    const q = call('warning', undefined, 'radio-qualifying-board');
    expect(radioFeed([call('box', 'PIT-4'), q])).toEqual([q]);
  });
});

describe('finishOdds', () => {
  // Races finish on a day inside their week: day 19 is in week 3, day 33 in week 5, day 60 in week 9.
  const f = forecast({ histogram: { 3: 1000, 5: 4000, 9: 4500 }, dayHistogram: { 19: 1000, 33: 4000, 60: 4500 }, trials: 10000, dnfRate: 0.05 });
  it('adds up races finished by the end of the week', () => {
    expect(finishOdds(f, 2).chance).toBe(0);
    expect(finishOdds(f, 3).chance).toBe(0.1);
    expect(finishOdds(f, 6).chance).toBe(0.5);
    expect(finishOdds(f, 40).chance).toBe(0.95);
  });
  it('dates the week the same way as the percentile dates', () => {
    expect(finishOdds(f, 9)).toMatchObject({ week: 9, date: '2027-01-16' });
    expect(f.p85Date).toBe(finishOdds(f, f.p85Weeks).date);
  });
  it('agrees with the on-time chance at the target week', () => {
    // Target 19 Dec is 35 days after the 14 Nov start: week 5.
    expect(finishOdds(f, 5).chance).toBe(0.5);
  });
  it('clamps fractional and negative weeks', () => {
    expect(finishOdds(f, 5.9).week).toBe(5);
    expect(finishOdds(f, -3)).toMatchObject({ week: 0, date: '2026-11-14', chance: 0 });
  });
});

describe('oddsWords', () => {
  it('never rounds a near-certainty to a certainty', () => {
    expect(oddsWords(0)).toBe('0%');
    expect(oddsWords(0.003)).toBe('<1%');
    expect(oddsWords(0.62)).toBe('62%');
    expect(oddsWords(0.998)).toBe('>99%');
    expect(oddsWords(1)).toBe('100%');
  });
});
