import { describe, expect, it } from 'vitest';
import {
  AUTO_RACE_START_MAX_WEEKS,
  autoRaceStart,
  resolveRaceStart,
  defaultRaceConfig,
  ensureRaceConfig,
  hasErrors, isIsoDate, mergeRaceConfig, normalizeRaceConfig, validateRaceConfig } from '../src/domain/config';
import { buildMockRace, mockRaceConfig } from '../src/domain/mockRace';
import type { RaceConfig } from '../src/domain/types';

const now = new Date('2026-11-08T12:00:00Z');
const valid: RaceConfig = {
  projectKey: 'PIT',
  raceStart: '2026-10-01',
  raceStartAuto: false,
  targetDate: '2026-12-20',
  targetAuto: false,
  throughputWeeks: 12,
  blockedStatuses: ['Blocked'],
  blockedLabels: ['blocked'],
  commitmentItems: null,
  commitmentDays: 14,
};

describe('isIsoDate', () => {
  it('accepts real calendar dates only', () => {
    expect(isIsoDate('2026-11-08')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('08/11/2026')).toBe(false);
    expect(isIsoDate('')).toBe(false);
    expect(isIsoDate(undefined)).toBe(false);
  });
});

describe('defaultRaceConfig', () => {
  it('is valid, with an automatic start (placeholder date) and a target six weeks out', () => {
    const c = defaultRaceConfig('PIT', now);
    expect(c).toEqual({
      projectKey: 'PIT',
      raceStart: '2026-10-11',
      raceStartAuto: true,
      targetDate: '2026-12-20',
      targetAuto: true,
      throughputWeeks: 12,
      blockedStatuses: ['Blocked'],
      blockedLabels: ['blocked'],
      commitmentItems: null,
      commitmentDays: 14,
    });
    expect(hasErrors(validateRaceConfig(c))).toBe(false);
  });
});

describe('validateRaceConfig', () => {
  it('passes a sensible setup', () => {
    expect(validateRaceConfig(valid)).toEqual({});
  });

  it('rejects a target on or before the start', () => {
    expect(validateRaceConfig({ ...valid, targetDate: '2026-10-01' }).targetDate).toMatch(/after/);
    expect(validateRaceConfig({ ...valid, targetDate: '2026-09-01' }).targetDate).toMatch(/after/);
  });

  it('rejects races beyond the forecast horizon', () => {
    expect(validateRaceConfig({ ...valid, targetDate: '2029-01-01' }).targetDate).toMatch(/104 weeks/);
  });

  it('rejects bad dates and throughput windows', () => {
    const e = validateRaceConfig({ ...valid, raceStart: 'nope', throughputWeeks: 1.5 });
    expect(e.raceStart).toBeDefined();
    expect(e.throughputWeeks).toBeDefined();
    expect(validateRaceConfig({ ...valid, throughputWeeks: Number.NaN }).throughputWeeks).toBeDefined();
    expect(validateRaceConfig({ ...valid, throughputWeeks: 53 }).throughputWeeks).toBeDefined();
    expect(validateRaceConfig({ ...valid, throughputWeeks: 2 }).throughputWeeks).toBeUndefined();
  });
});

describe('mergeRaceConfig', () => {
  it('copies only known fields and never changes the project', () => {
    const merged = mergeRaceConfig(valid, { projectKey: 'OTHER', targetDate: '2027-01-15', evil: true });
    expect(merged).toEqual({ ...valid, targetDate: '2027-01-15' });
  });

  it('coerces throughput weeks so validation can reject junk', () => {
    expect(mergeRaceConfig(valid, { throughputWeeks: '8' }).throughputWeeks).toBe(8);
    expect(hasErrors(validateRaceConfig(mergeRaceConfig(valid, { throughputWeeks: 'abc' })))).toBe(true);
  });

  it('tolerates a missing patch', () => {
    expect(mergeRaceConfig(valid, undefined)).toEqual(valid);
  });
});

describe('mock race honours the setup', () => {
  it('a later target date raises the on-time probability', () => {
    const base = mockRaceConfig(now);
    const tight = buildMockRace(now, { ...base, targetDate: '2026-11-22' });
    const loose = buildMockRace(now, { ...base, targetDate: '2027-06-01' });
    expect(tight.forecast.targetDate).toBe('2026-11-22');
    expect(loose.forecast.onTimeProbability!).toBeGreaterThan(tight.forecast.onTimeProbability!);
  });
});

describe('blocked rules in the race setup', () => {
  it('merges cleaned lists and ignores non-arrays', () => {
    const m = mergeRaceConfig(valid, { blockedStatuses: [' On hold ', 'on HOLD', '', 'Impeded'], blockedLabels: 'blocked' });
    expect(m.blockedStatuses).toEqual(['On hold', 'Impeded']);
    expect(m.blockedLabels).toEqual(['blocked']);
  });

  it('flags labels with spaces, over-long entries and too many entries', () => {
    expect(validateRaceConfig({ ...valid, blockedLabels: ['waiting on vendor'] }).blockedLabels).toMatch(/spaces/);
    expect(validateRaceConfig({ ...valid, blockedStatuses: ['x'.repeat(41)] }).blockedStatuses).toMatch(/40/);
    const eleven = Array.from({ length: 11 }, (_, i) => `s${i}`);
    expect(validateRaceConfig({ ...valid, blockedStatuses: eleven }).blockedStatuses).toMatch(/10/);
  });

  it('allows empty lists', () => {
    expect(validateRaceConfig({ ...valid, blockedStatuses: [], blockedLabels: [] })).toEqual({});
  });
});

describe('normalizeRaceConfig', () => {
  it('gives configs saved before the blocked rules and commitment the defaults', () => {
    const old = { projectKey: 'PIT', raceStart: '2026-10-01', targetDate: '2026-12-20', throughputWeeks: 8 };
    expect(normalizeRaceConfig(old, 'PIT', now)).toEqual({ ...valid, throughputWeeks: 8 });
  });

  it('keeps an explicitly empty list and the requested project key', () => {
    const c = normalizeRaceConfig({ ...valid, projectKey: 'OTHER', blockedLabels: [] }, 'PIT', now);
    expect(c.blockedLabels).toEqual([]);
    expect(c.projectKey).toBe('PIT');
  });

  it('falls back to the default for nothing stored or garbage', () => {
    expect(normalizeRaceConfig(undefined, 'PIT', now)).toEqual(defaultRaceConfig('PIT', now));
    expect(normalizeRaceConfig({ raceStart: 'soon', throughputWeeks: 'x' }, 'PIT', now)).toEqual(defaultRaceConfig('PIT', now));
  });
});

describe('qualifying commitment in the race setup', () => {
  it('is off by default and accepts a whole number of items', () => {
    expect(validateRaceConfig({ ...valid, commitmentItems: 12 })).toEqual({});
  });

  it('rejects fractions, zero and absurd commitments', () => {
    for (const items of [0, 2.5, 1000, Number.NaN]) {
      expect(validateRaceConfig({ ...valid, commitmentItems: items }).commitmentItems).toBeDefined();
    }
  });

  it('keeps the window between 1 and 56 days', () => {
    expect(validateRaceConfig({ ...valid, commitmentDays: 0 }).commitmentDays).toBeDefined();
    expect(validateRaceConfig({ ...valid, commitmentDays: 57 }).commitmentDays).toBeDefined();
    expect(validateRaceConfig({ ...valid, commitmentDays: 56 })).toEqual({});
  });

  it('merges an emptied field to null and leaves untouched fields alone', () => {
    const base = { ...valid, commitmentItems: 10 };
    expect(mergeRaceConfig(base, { commitmentItems: null }).commitmentItems).toBeNull();
    expect(mergeRaceConfig(base, { commitmentItems: '' }).commitmentItems).toBeNull();
    expect(mergeRaceConfig(base, { commitmentItems: '8', commitmentDays: '10' })).toMatchObject({ commitmentItems: 8, commitmentDays: 10 });
    expect(mergeRaceConfig(base, {})).toMatchObject({ commitmentItems: 10, commitmentDays: 14 });
  });

  it('ignores a stored commitment of the wrong type', () => {
    expect(normalizeRaceConfig({ ...valid, commitmentItems: 'lots' }, 'PIT', now).commitmentItems).toBeNull();
  });
});

describe('automatic race start', () => {
  const today = new Date('2026-12-02T16:00:00Z');

  it('starts on the day of the first issue for a young project (live PIT)', () => {
    expect(autoRaceStart(['2026-11-10T09:00:00Z', '2026-11-09T21:07:47.724+0000'], today)).toBe('2026-11-09');
  });

  it('never starts more than 12 weeks ago, however old the project', () => {
    expect(AUTO_RACE_START_MAX_WEEKS).toBe(12);
    expect(autoRaceStart(['2021-03-01T00:00:00Z'], today)).toBe('2026-09-09');
  });

  it('starts today when there are no dated issues', () => {
    expect(autoRaceStart([], today)).toBe('2026-12-02');
    expect(autoRaceStart(['garbage'], today)).toBe('2026-12-02');
  });

  it('is the default for a project with no saved setup', () => {
    expect(defaultRaceConfig('PIT', today).raceStartAuto).toBe(true);
    expect(normalizeRaceConfig(undefined, 'PIT', today).raceStartAuto).toBe(true);
  });

  it('keeps setups saved before auto starts existed manual, since someone chose that date', () => {
    const old = { ...valid } as Record<string, unknown>;
    delete old.raceStartAuto;
    expect(normalizeRaceConfig(old, 'PIT', today)).toMatchObject({ raceStart: '2026-10-01', raceStartAuto: false });
  });

  it('fills in the start only when auto', () => {
    const created = ['2026-11-09T21:07:00Z'];
    expect(resolveRaceStart({ ...valid, raceStartAuto: true }, created, today).raceStart).toBe('2026-11-09');
    expect(resolveRaceStart(valid, created, today).raceStart).toBe('2026-10-01');
  });

  it('lets a save switch between auto and a chosen date', () => {
    expect(mergeRaceConfig({ ...valid, raceStartAuto: true }, { raceStart: '2026-11-12', raceStartAuto: false }))
      .toMatchObject({ raceStart: '2026-11-12', raceStartAuto: false });
    expect(mergeRaceConfig(valid, { raceStartAuto: 'yes' }).raceStartAuto).toBe(false);
  });
});

describe('the default target never rolls', () => {
  const DAY = 86_400_000;
  const created = ['2026-11-09T21:07:00Z', '2026-11-20T10:00:00Z'];

  it('is worked out once, then read back unchanged on every later day', () => {
    const day1 = new Date('2026-12-17T09:00:00Z');
    const first = ensureRaceConfig(undefined, 'PIT', created, day1);
    expect(first.created).toBe(true);
    expect(first.config).toMatchObject({ targetDate: '2027-01-28', targetAuto: true, raceStart: '2026-11-09', raceStartAuto: true });

    // What the store holds after the first load, round-tripped as JSON like KVS does.
    const stored = JSON.parse(JSON.stringify(first.config));
    for (let d = 1; d <= 30; d++) {
      const later = new Date(day1.getTime() + d * DAY);
      // Even with new, older issues showing up, nothing stored is recomputed.
      const again = ensureRaceConfig(stored, 'PIT', ['2026-10-01T00:00:00Z', ...created], later);
      expect(again.created).toBe(false);
      expect(again.config).toEqual(first.config);
    }
  });

  it('only the unsaved default moves with the calendar, which is why it is stored', () => {
    const a = defaultRaceConfig('PIT', new Date('2026-12-17T09:00:00Z'));
    const b = defaultRaceConfig('PIT', new Date('2026-12-18T09:00:00Z'));
    expect(a.targetDate).not.toBe(b.targetDate);
  });

  it('becomes chosen once race setup is saved, even with the same date; other patches leave it automatic', () => {
    const base = ensureRaceConfig(undefined, 'PIT', created, new Date('2026-12-17T09:00:00Z')).config;
    expect(mergeRaceConfig(base, { targetDate: base.targetDate }).targetAuto).toBe(false);
    expect(mergeRaceConfig(base, { throughputWeeks: 10 }).targetAuto).toBe(true);
    expect(mergeRaceConfig(base, { targetDate: '2027-01-29' })).toMatchObject({ targetDate: '2027-01-29', targetAuto: false });
  });

  it('treats a target saved before the flag existed as chosen', () => {
    expect(normalizeRaceConfig({ raceStart: '2026-10-01', targetDate: '2026-12-20' }, 'PIT', now).targetAuto).toBe(false);
  });
});
