/**
 * Demo releases (Jira fix versions) for the seed. Pure, so the rules are tested
 * without a Jira site (test/seedRelease.test.mjs).
 *
 * The first release is the race the demo tells: every story is in it, and its
 * date is picked from the live forecast so the on-time chance sits mid-range and
 * cutting the troubled epic visibly moves it.
 */

/** The releases the demo project should have. Dates are YYYY-MM-DD. */
export const DEMO_RELEASES = [
  { name: 'Release 1.0', releaseDate: '2027-01-29', description: 'Checkout relaunch: payments, auth, fraud and mobile.' },
];

/**
 * What to do so the project has `wanted`: create the missing ones, and update a
 * same-named one whose date or description drifted. Released versions are never
 * touched (that's history). Matching is by exact name.
 */
export function planReleases(existing, wanted = DEMO_RELEASES) {
  const byName = new Map(existing.map((v) => [v.name, v]));
  const create = [];
  const update = [];
  for (const w of wanted) {
    const have = byName.get(w.name);
    if (!have) create.push(w);
    else if (!have.released && (have.releaseDate !== w.releaseDate || (have.description ?? '') !== w.description)) {
      update.push({ id: have.id, ...w });
    }
  }
  return { create, update };
}

/** Story keys that still need the race's fix version: any with no fix version at all. */
export function missingFixVersion(issues) {
  return issues.filter((i) => !(i.fields?.fixVersions ?? []).length).map((i) => i.key);
}
