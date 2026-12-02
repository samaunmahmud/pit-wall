#!/usr/bin/env node
/**
 * Pit Wall demo-data seeder.
 *
 * WHY: forecasting needs real history, and Jira's API can't backdate when issues
 * were created or transitioned. So we create a realistic project now and "tick"
 * it forward once a day until the demo, building genuine throughput history.
 *
 *   node scripts/seed/seed-demo.mjs init     # create epics + backlog + sprints (run once)
 *   node scripts/seed/seed-demo.mjs sprints  # set up sprints only (safe to re-run)
 *   node scripts/seed/seed-demo.mjs releases # set up the demo release (safe to re-run)
 *   node scripts/seed/seed-demo.mjs tick     # advance one simulated work day
 *
 * Sprints: one active sprint plus two planned future sprints, two weeks each.
 * The tick closes the active sprint on its end date, starts the next and rolls
 * unfinished work over. Planning rules live in sprintPlan.mjs (pure, tested).
 *
 * Env (put in .env, never commit):
 *   JIRA_BASE_URL=https://your-site.atlassian.net
 *   JIRA_EMAIL=you@example.com
 *   JIRA_API_TOKEN=...            (id.atlassian.com → Security → API tokens)
 *   JIRA_PROJECT_KEY=PIT
 */
import { readFileSync, existsSync } from 'node:fs';
import {
  batches,
  dailyThroughput,
  futureSprintSize,
  orderForStart,
  planRollover,
  planSprintScope,
  planSprintSetup,
  workdaysBetween,
} from './sprintPlan.mjs';
import { DEMO_RELEASES, missingFixVersion, planReleases } from './releasePlan.mjs';

// Minimal .env loader (no dependency).
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEY = 'PIT' } = process.env;
if (!JIRA_BASE_URL || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Missing JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN');
  process.exit(1);
}
const AUTH = 'Basic ' + Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');

class JiraError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function jira(path, init = {}) {
  const res = await fetch(`${JIRA_BASE_URL}${path}`, {
    ...init,
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new JiraError(res.status, `${init.method ?? 'GET'} ${path} → ${res.status}: ${await res.text()}`);
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const EPICS = [
  { name: 'Payments API v2', size: 26, stories: ['Idempotency keys', 'Refund endpoint', 'Webhook retries', 'Currency rounding', 'Rate limiting'] },
  { name: 'SSO & Auth', size: 20, stories: ['SAML login', 'Session rotation', 'MFA enrolment', 'Token revocation'] },
  { name: 'Mobile checkout', size: 28, stories: ['Apple Pay sheet', 'Address autocomplete', 'Cart persistence', 'Error states'] },
  { name: 'Fraud signals', size: 18, stories: ['Velocity checks', 'Device fingerprint', 'Rules engine', 'Review queue'] },
  { name: 'Merchant dashboard', size: 22, stories: ['Payout table', 'CSV export', 'Dispute view', 'Filters'] },
  { name: 'Observability', size: 12, stories: ['Tracing', 'SLO alerts', 'Error budget board'] },
];

const rand = (n) => Math.floor(Math.random() * n);
const chance = (p) => Math.random() < p;

async function issueTypes() {
  const meta = await jira(`/rest/api/3/project/${JIRA_PROJECT_KEY}`);
  const types = meta.issueTypes.map((t) => t.name);
  const epic = types.find((t) => /epic/i.test(t));
  const story = types.find((t) => /story/i.test(t)) ?? types.find((t) => /task/i.test(t));
  if (!epic || !story) throw new Error(`Project needs Epic and Story/Task issue types. Found: ${types.join(', ')}`);
  return { epic, story };
}

async function createIssue(fields) {
  return jira('/rest/api/3/issue', { method: 'POST', body: JSON.stringify({ fields: { project: { key: JIRA_PROJECT_KEY }, ...fields } }) });
}

async function init() {
  const t = await issueTypes();
  for (const e of EPICS) {
    const epic = await createIssue({ issuetype: { name: t.epic }, summary: e.name });
    console.log(`Epic ${epic.key} ${e.name}`);
    for (let i = 0; i < e.size; i++) {
      const base = e.stories[i % e.stories.length];
      await createIssue({ issuetype: { name: t.story }, summary: `${base} — part ${Math.floor(i / e.stories.length) + 1}`, parent: { key: epic.key } });
    }
  }
  await sprints();
  await releases();
  console.log('Init done. Now run `tick` once a day (see .github/workflows/seed-tick.yml).');
}

async function search(jql, fields = ['summary', 'status', 'labels', 'parent']) {
  const out = [];
  let nextPageToken;
  do {
    const body = await jira('/rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql, fields, maxResults: 100, nextPageToken }),
    });
    out.push(...body.issues);
    nextPageToken = body.isLast ? undefined : body.nextPageToken;
  } while (nextPageToken);
  return out;
}

async function transitionTo(key, categoryKey) {
  const { transitions } = await jira(`/rest/api/3/issue/${key}/transitions`);
  const tr = transitions.find((x) => x.to?.statusCategory?.key === categoryKey);
  if (!tr) return false;
  await jira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: tr.id } }) });
  return true;
}

async function setBlocked(key, labels, blocked) {
  const next = blocked ? [...new Set([...labels, 'blocked'])] : labels.filter((l) => l !== 'blocked');
  await jira(`/rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ fields: { labels: next } }) });
}

// ---------- Sprints (Jira Software agile API) ----------

/** Thrown when the project can't hold sprints; the message says what to switch on. */
class SprintsUnavailable extends Error {}

const ENABLE_SPRINTS =
  `In Jira, open project ${JIRA_PROJECT_KEY} → Project settings → Features, and turn on "Sprints" ` +
  '(team-managed project). For a company-managed project, the project needs a Scrum board instead ' +
  '(Board menu → Create board → Scrum). Then run `npm run seed:sprints`.';

async function sprintBoardId() {
  const page = await jira(`/rest/agile/1.0/board?projectKeyOrId=${JIRA_PROJECT_KEY}`);
  // Team-managed boards report type "simple" even with sprints on; kanban never has sprints.
  const board = (page?.values ?? []).find((b) => ['scrum', 'simple'].includes(String(b.type).toLowerCase()));
  if (!board) throw new SprintsUnavailable(`No scrum board found for ${JIRA_PROJECT_KEY}. ${ENABLE_SPRINTS}`);
  return board.id;
}

async function boardSprints(boardId) {
  const out = [];
  for (let startAt = 0; ; ) {
    let page;
    try {
      page = await jira(`/rest/agile/1.0/board/${boardId}/sprint?startAt=${startAt}&maxResults=50`);
    } catch (err) {
      if (err.status === 400) throw new SprintsUnavailable(`Sprints are switched off for ${JIRA_PROJECT_KEY}. ${ENABLE_SPRINTS}`);
      throw err;
    }
    out.push(...(page?.values ?? []));
    if (page?.isLast !== false || !page.values?.length) return out;
    startAt += page.values.length;
  }
}

const updateSprint = (id, fields) => jira(`/rest/agile/1.0/sprint/${id}`, { method: 'POST', body: JSON.stringify(fields) });

async function createSprint(boardId, { name, startDate, endDate }) {
  return jira('/rest/agile/1.0/sprint', { method: 'POST', body: JSON.stringify({ name, originBoardId: boardId, startDate, endDate }) });
}

async function moveToSprint(sprintId, keys) {
  for (const batch of batches(keys)) {
    await jira(`/rest/agile/1.0/sprint/${sprintId}/issue`, { method: 'POST', body: JSON.stringify({ issues: batch }) });
  }
}

const keysOf = async (jql) => (await search(jql, ['status'])).map((i) => i.key);
const dayOf = (iso) => iso.slice(0, 10);

async function applySetup(boardId, plan) {
  for (const w of plan.warnings) console.warn(`Sprints: ${w}`);
  for (const step of plan.steps) {
    if (step.type === 'create') {
      const created = await createSprint(boardId, step);
      if (step.start) await updateSprint(created.id, { state: 'active', startDate: step.startDate, endDate: step.endDate });
      console.log(`Sprint ${step.start ? 'created and started' : 'created'}: ${step.name} (${dayOf(step.startDate)} → ${dayOf(step.endDate)})`);
    } else if (step.type === 'start') {
      await updateSprint(step.id, { name: step.name, state: 'active', startDate: step.startDate, endDate: step.endDate });
      console.log(`Sprint started: ${step.name} (${dayOf(step.startDate)} → ${dayOf(step.endDate)})`);
    } else if (step.type === 'update') {
      await updateSprint(step.id, { startDate: step.startDate, endDate: step.endDate });
      console.log(`Sprint dates planned: #${step.id} (${dayOf(step.startDate)} → ${dayOf(step.endDate)})`);
    }
  }
}

/**
 * Fills sprints that are still empty. An empty active sprint gets the full
 * initial scope (done this past week + in progress + enough to-do work for a
 * slightly ambitious commitment); empty future sprints get the next backlog items.
 * Sprints that already hold work are never touched, so this is safe to re-run.
 */
async function fillEmptySprints(t, sprintsNow, now) {
  const active = sprintsNow.find((s) => s.state === 'active');
  const future = sprintsNow.filter((s) => s.state === 'future');
  const base = `project = "${JIRA_PROJECT_KEY}" AND issuetype != "${t.epic}" AND sprint is EMPTY`;
  const throughput = dailyThroughput((await keysOf(`project = "${JIRA_PROJECT_KEY}" AND issuetype != "${t.epic}" AND statusCategory = Done AND resolved >= -14d`)).length);
  const isEmpty = async (s) => (await keysOf(`sprint = ${s.id}`)).length === 0;
  const todo = await keysOf(`${base} AND statusCategory = "To Do" ORDER BY Rank ASC`);
  const emptyFuture = [];
  for (const s of future) if (await isEmpty(s)) emptyFuture.push(s);

  if (active && (await isEmpty(active))) {
    const scope = planSprintScope({
      doneThisSprint: await keysOf(`${base} AND statusCategory = Done AND resolved >= "${dayOf(active.startDate)}"`),
      inProgress: await keysOf(`${base} AND statusCategory = "In Progress" ORDER BY Rank ASC`),
      todo,
      throughput,
      workdaysLeft: workdaysBetween(now, new Date(active.endDate)),
      futureCount: emptyFuture.length,
    });
    await moveToSprint(active.id, scope.active);
    console.log(`Sprint scope: ${active.name} ← ${scope.active.length} issues (pace ${throughput.toFixed(1)}/day)`);
    for (const [i, s] of emptyFuture.entries()) {
      await moveToSprint(s.id, scope.future[i]);
      console.log(`Sprint scope: ${s.name} ← ${scope.future[i].length} issues`);
    }
    return;
  }
  let rest = todo;
  for (const s of emptyFuture) {
    // Index 1: a newly added sprint further out is planned lighter, like real teams do.
    const take = rest.slice(0, futureSprintSize(throughput, future.indexOf(s) === 0 ? 0 : 1));
    rest = rest.slice(take.length);
    await moveToSprint(s.id, take);
    console.log(`Sprint scope: ${s.name} ← ${take.length} issues`);
  }
}

/** End of sprint: close it, start the next, carry unfinished work over. */
async function rollover(boardId, sprintsNow, now) {
  const plan = planRollover(sprintsNow, now);
  if (!plan) return false;
  // Recorded before closing: the API doesn't document where unfinished issues go on close.
  const unfinished = await keysOf(`sprint = ${plan.closeId} AND statusCategory != Done`);
  await updateSprint(plan.closeId, { state: 'closed' });
  let nextId = plan.startId;
  if (nextId) {
    await updateSprint(nextId, { state: 'active', startDate: plan.startDate, endDate: plan.endDate });
  } else {
    const created = await createSprint(boardId, { name: `${plan.closeName} (next)`, startDate: plan.startDate, endDate: plan.endDate });
    nextId = created.id;
    await updateSprint(nextId, { state: 'active', startDate: plan.startDate, endDate: plan.endDate });
  }
  await moveToSprint(nextId, unfinished);
  console.log(`Sprint closed: ${plan.closeName}; started ${plan.startName ?? 'a new sprint'} (ends ${dayOf(plan.endDate)}); rolled over ${unfinished.length} unfinished`);
  return true;
}

/** Idempotent: brings the board to one active + two planned future sprints, fills empty ones. */
async function ensureSprints(t, { allowRollover }) {
  const boardId = await sprintBoardId();
  const now = new Date();
  if (allowRollover) await rollover(boardId, await boardSprints(boardId), now);
  await applySetup(boardId, planSprintSetup(await boardSprints(boardId), JIRA_PROJECT_KEY, now));
  const open = (await boardSprints(boardId)).filter((s) => s.state === 'active' || s.state === 'future');
  await fillEmptySprints(t, open, now);
  const active = open.find((s) => s.state === 'active');
  return active ? { id: active.id, keys: await keysOf(`sprint = ${active.id}`) } : null;
}

async function sprints() {
  try {
    await ensureSprints(await issueTypes(), { allowRollover: false });
    const boardId = await sprintBoardId();
    for (const s of await boardSprints(boardId)) {
      if (s.state === 'closed') continue;
      const n = (await keysOf(`sprint = ${s.id}`)).length;
      console.log(`  ${s.state.padEnd(6)} ${s.name}: ${dayOf(s.startDate ?? '—         ')} → ${dayOf(s.endDate ?? '—         ')}, ${n} issues`);
    }
  } catch (err) {
    if (err instanceof SprintsUnavailable) {
      console.error(err.message);
      process.exit(2);
    }
    throw err;
  }
}


// ---------- Releases (fix versions) ----------

const RELEASES_FEATURE = 'jsw.agility.releases';

/** Team-managed projects ship with Releases switched off; versions need it on. */
async function enableReleases() {
  const { features } = await jira(`/rest/api/3/project/${JIRA_PROJECT_KEY}/features`);
  const f = features.find((x) => x.feature === RELEASES_FEATURE);
  if (f && f.state !== 'ENABLED') {
    await jira(`/rest/api/3/project/${JIRA_PROJECT_KEY}/features/${RELEASES_FEATURE}`, { method: 'PUT', body: JSON.stringify({ state: 'ENABLED' }) });
    console.log('Releases feature switched on');
  }
}

/**
 * The demo releases exist with the planned dates, and every story without a fix
 * version joins the first one (the race). Runs daily, so follow-ups the tick adds
 * join the release the next day, as on a real board.
 */
async function ensureReleases(t) {
  await enableReleases();
  const { id: projectId } = await jira(`/rest/api/3/project/${JIRA_PROJECT_KEY}`);
  const existing = await jira(`/rest/api/3/project/${JIRA_PROJECT_KEY}/versions`);
  const plan = planReleases(existing);
  for (const r of plan.create) {
    await jira('/rest/api/3/version', { method: 'POST', body: JSON.stringify({ ...r, projectId: Number(projectId), released: false }) });
    console.log(`Release created: ${r.name} (${r.releaseDate})`);
  }
  for (const r of plan.update) {
    const { id, ...fields } = r;
    await jira(`/rest/api/3/version/${id}`, { method: 'PUT', body: JSON.stringify(fields) });
    console.log(`Release updated: ${r.name} (${r.releaseDate})`);
  }
  const race = (await jira(`/rest/api/3/project/${JIRA_PROJECT_KEY}/versions`)).find((v) => v.name === DEMO_RELEASES[0].name);
  const stories = await search(`project = "${JIRA_PROJECT_KEY}" AND issuetype != "${t.epic}" AND fixVersion is EMPTY`, ['fixVersions']);
  const keys = missingFixVersion(stories);
  for (const key of keys) {
    await jira(`/rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ update: { fixVersions: [{ add: { id: race.id } }] } }) });
  }
  if (keys.length) console.log(`Release scope: ${race.name} ← ${keys.length} issues`);
  return race;
}

async function releases() {
  const race = await ensureReleases(await issueTypes());
  const n = (await keysOf(`project = "${JIRA_PROJECT_KEY}" AND fixVersion = ${race.id}`)).length;
  console.log(`  ${race.name}: release date ${race.releaseDate}, ${n} issues`);
}

/**
 * One simulated work day. Throughput varies day to day; two epics are
 * deliberately "troubled" (more blockers, more scope creep) so the demo
 * has a story to tell.
 */
async function tick() {
  const t = await issueTypes();
  // Sprint housekeeping runs every day, so a sprint ending on a weekend still rolls over.
  let activeSprint = null;
  try {
    activeSprint = await ensureSprints(t, { allowRollover: true });
  } catch (err) {
    // The daily tick must keep building history even if sprints are off.
    console.warn(`Sprints skipped: ${err.message}`);
  }
  const day = new Date().getUTCDay();
  if (day === 0 || day === 6) return console.log('Weekend — pit lane closed.');
  const issues = await search(`project = "${JIRA_PROJECT_KEY}" AND issuetype != "${t.epic}" AND statusCategory != Done`);
  const troubled = new Set(['SSO & Auth', 'Fraud signals']);
  const epics = await search(`project = "${JIRA_PROJECT_KEY}" AND issuetype = "${t.epic}"`);
  const epicName = new Map(epics.map((e) => [e.key, e.fields.summary ?? '']));

  const inProgress = issues.filter((i) => i.fields.status.statusCategory.key === 'indeterminate');
  const todo = issues.filter((i) => i.fields.status.statusCategory.key === 'new');
  let finished = 0, started = 0, blocked = 0, unblocked = 0, added = 0;

  for (const i of inProgress) {
    const isBlocked = i.fields.labels.includes('blocked');
    const trouble = troubled.has(epicName.get(i.fields.parent?.key) ?? '');
    if (isBlocked) {
      if (chance(trouble ? 0.15 : 0.4)) { await setBlocked(i.key, i.fields.labels, false); unblocked++; }
      continue;
    }
    if (chance(trouble ? 0.04 : 0.02)) { await setBlocked(i.key, i.fields.labels, true); blocked++; continue; }
    if (chance(trouble ? 0.18 : 0.32) && (await transitionTo(i.key, 'done'))) finished++;
  }

  // The active sprint's own to-do work gets picked up first; anything pulled in
  // from outside joins the sprint (mid-sprint scope, as on a real board).
  const startToday = 2 + rand(3);
  const order = orderForStart(todo.map((i) => i.key), activeSprint?.keys ?? []);
  const pulledIn = [];
  for (const key of order.slice(0, startToday)) {
    if (!(await transitionTo(key, 'indeterminate'))) continue;
    started++;
    if (activeSprint && !activeSprint.keys.includes(key)) pulledIn.push(key);
  }
  if (activeSprint && pulledIn.length) await moveToSprint(activeSprint.id, pulledIn);

  // Scope creep: mostly on troubled epics.
  for (const e of epics) {
    if (chance(troubled.has(e.fields.summary ?? '') ? 0.25 : 0.05)) {
      await createIssue({ issuetype: { name: t.story }, summary: `Follow-up: ${e.fields.summary} edge case`, parent: { key: e.key } });
      added++;
    }
  }
  try {
    await ensureReleases(t);
  } catch (err) {
    // History matters more than the release: never fail the tick over it.
    console.warn(`Releases skipped: ${err.message}`);
  }
  console.log(
    `Tick: finished ${finished}, started ${started}${pulledIn.length ? ` (${pulledIn.length} pulled into the sprint)` : ''}, ` +
      `blocked ${blocked}, unblocked ${unblocked}, scope +${added}`,
  );
}

const cmd = process.argv[2];
if (cmd === 'init') await init();
else if (cmd === 'sprints') await sprints();
else if (cmd === 'releases') await releases();
else if (cmd === 'tick') await tick();
else console.log('Usage: seed-demo.mjs init|sprints|releases|tick');
