import { describe, expect, it } from 'vitest';
import { daysBetween, forecastTimeline, mostUrgentCall, raceHeadline, shortDate } from '../src/domain/raceStatus';
import { gaugeLevel, TELEMETRY_LIMITS } from '../src/domain/telemetry';
import type { DatedForecast, RadioCall } from '../src/domain/types';

const NOW = '2026-11-14T10:00:00.000Z';

const forecast = (over: Partial<DatedForecast> = {}): DatedForecast => ({
  trials: 10000,
  p50Weeks: 6,
  p85Weeks: 9,
  p95Weeks: 11,
  histogram: {},
  dnfRate: 0,
  startDate: '2026-11-14',
  p50Date: '2027-01-02',
  p85Date: '2027-01-16',
  p95Date: '2027-01-30',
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
    expect(h.verdict).toBe('10% chance of making 19 Dec. Box box.');
    expect(h.detail).toBe('P85 finish 16 Jan 2027, 28 days after target.');
  });
  it('uses the shared 80/50 bands', () => {
    expect(raceHeadline(forecast({ onTimeProbability: 0.5 }), true, NOW).status).toBe('at_risk');
    expect(raceHeadline(forecast({ onTimeProbability: 0.8 }), true, NOW).status).toBe('on_track');
  });
  it('reports days to spare when the P85 finish is early', () => {
    const h = raceHeadline(forecast({ onTimeProbability: 0.9, p85Date: '2026-12-18' }), true, NOW);
    expect(h.detail).toBe('P85 finish 18 Dec, 1 day to spare.');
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

describe('forecastTimeline', () => {
  it('runs from today, in date order, with room after the last mark', () => {
    const marks = forecastTimeline(forecast(), NOW);
    const at = Object.fromEntries(marks.map((m) => [m.key, m.at]));
    expect(at.today).toBe(0);
    expect(at.today! < at.target! && at.target! < at.p50! && at.p50! < at.p85! && at.p85! < at.p95!).toBe(true);
    expect(at.p95).toBeLessThan(1);
  });
  it('omits the target mark when there is no target', () => {
    expect(forecastTimeline(forecast({ targetDate: undefined }), NOW).map((m) => m.key)).not.toContain('target');
  });
});

describe('gaugeLevel', () => {
  it('uses the same limits as the car state', () => {
    expect(gaugeLevel(TELEMETRY_LIMITS.engineTemp.watch - 1, TELEMETRY_LIMITS.engineTemp)).toBe('green');
    expect(gaugeLevel(TELEMETRY_LIMITS.engineTemp.watch, TELEMETRY_LIMITS.engineTemp)).toBe('amber');
    expect(gaugeLevel(TELEMETRY_LIMITS.tyreWear.box, TELEMETRY_LIMITS.tyreWear)).toBe('red');
  });
});
