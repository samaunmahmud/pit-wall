import { describe, expect, it } from 'vitest';
import { DEMO_RELEASES, missingFixVersion, planReleases } from '../scripts/seed/releasePlan.mjs';

describe('planReleases', () => {
  it('creates the demo release on a project with none', () => {
    expect(planReleases([])).toEqual({ create: DEMO_RELEASES, update: [] });
  });

  it('is a no-op once the release exists as wanted (safe to run every day)', () => {
    const existing = DEMO_RELEASES.map((r, i) => ({ id: String(i), released: false, ...r }));
    expect(planReleases(existing)).toEqual({ create: [], update: [] });
  });

  it('moves the date of an unreleased same-named version, but never touches a released one', () => {
    const w = { name: 'R1', releaseDate: '2027-01-29', description: 'd' };
    expect(planReleases([{ id: '7', name: 'R1', releaseDate: '2027-02-24', description: 'd', released: false }], [w]).update)
      .toEqual([{ id: '7', ...w }]);
    expect(planReleases([{ id: '7', name: 'R1', releaseDate: '2026-01-01', description: 'd', released: true }], [w]))
      .toEqual({ create: [], update: [] });
  });

  it('the demo race release is dated and unreleased', () => {
    expect(DEMO_RELEASES[0].releaseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('missingFixVersion', () => {
  it('lists only issues with no fix version', () => {
    const issues = [
      { key: 'PIT-2', fields: { fixVersions: [] } },
      { key: 'PIT-3', fields: { fixVersions: [{ id: '1' }] } },
      { key: 'PIT-4', fields: {} },
    ];
    expect(missingFixVersion(issues)).toEqual(['PIT-2', 'PIT-4']);
  });
});
