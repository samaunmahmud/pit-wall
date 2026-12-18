import { describe, expect, it } from 'vitest';
import { formatDnfRate, longDate } from '../src/domain/format';

describe('formatDnfRate', () => {
  it('hides the row when no simulated race failed to finish', () => {
    expect(formatDnfRate(0)).toBeNull();
  });

  it('shows "<1%" for any non-zero rate under 1%, never "0%"', () => {
    expect(formatDnfRate(0.0001)).toBe('<1%'); // 1 race in 10,000
    expect(formatDnfRate(0.004)).toBe('<1%');
    expect(formatDnfRate(0.0099)).toBe('<1%');
  });

  it('rounds 1% and above to whole percent', () => {
    expect(formatDnfRate(0.01)).toBe('1%');
    expect(formatDnfRate(0.126)).toBe('13%');
    expect(formatDnfRate(1)).toBe('100%');
  });

  it('treats invalid input as nothing to show', () => {
    expect(formatDnfRate(Number.NaN)).toBeNull();
    expect(formatDnfRate(-0.2)).toBeNull();
  });
});

describe('longDate', () => {
  it('writes day, short month and year, from a date or a timestamp', () => {
    expect(longDate('2027-01-22')).toBe('22 Jan 2027');
    expect(longDate('2026-12-05T23:30:00Z')).toBe('5 Dec 2026');
  });
  it('returns input it cannot read unchanged', () => {
    expect(longDate('soon')).toBe('soon');
  });
});
