#!/usr/bin/env node
/**
 * Pit Wall demo-data seeder.
 *
 * WHY: forecasting needs real history, and Jira's API can't backdate when issues
 * were created or transitioned. So we create a realistic project now and "tick"
 * it forward once a day until the demo, building genuine throughput history.
 *
 *   node scripts/seed/seed-demo.mjs init   # create epics + backlog (run once)
 *   node scripts/seed/seed-demo.mjs tick   # advance one simulated work day
 *
 * Env (put in .env, never commit):
 *   JIRA_BASE_URL=https://your-site.atlassian.net
 *   JIRA_EMAIL=you@example.com
 *   JIRA_API_TOKEN=...            (id.atlassian.com → Security → API tokens)
 *   JIRA_PROJECT_KEY=PIT
 */
import { readFileSync, existsSync } from 'node:fs';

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

async function jira(path, init = {}) {
  const res = await fetch(`${JIRA_BASE_URL}${path}`, {
    ...init,
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status}: ${await res.text()}`);
  return res.status === 204 ? null : res.json();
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
  console.log('Init done. Now run `tick` once a day (see .github/workflows/seed-tick.yml).');
}

async function search(jql) {
  const out = [];
  let nextPageToken;
  do {
    const body = await jira('/rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql, fields: ['summary', 'status', 'labels', 'parent'], maxResults: 100, nextPageToken }),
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

/**
 * One simulated work day. Throughput varies day to day; two epics are
 * deliberately "troubled" (more blockers, more scope creep) so the demo
 * has a story to tell.
 */
async function tick() {
  const day = new Date().getUTCDay();
  if (day === 0 || day === 6) return console.log('Weekend — pit lane closed.');
  const t = await issueTypes();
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

  const startToday = 2 + rand(3);
  for (const i of todo.slice(0, startToday)) if (await transitionTo(i.key, 'indeterminate')) started++;

  // Scope creep: mostly on troubled epics.
  for (const e of epics) {
    if (chance(troubled.has(e.fields.summary ?? '') ? 0.25 : 0.05)) {
      await createIssue({ issuetype: { name: t.story }, summary: `Follow-up: ${e.fields.summary} edge case`, parent: { key: e.key } });
      added++;
    }
  }
  console.log(`Tick: finished ${finished}, started ${started}, blocked ${blocked}, unblocked ${unblocked}, scope +${added}`);
}

const cmd = process.argv[2];
if (cmd === 'init') await init();
else if (cmd === 'tick') await tick();
else console.log('Usage: seed-demo.mjs init|tick');
