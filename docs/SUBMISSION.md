# Pit Wall: submission notes (Codegeist 2026)

Category: **Apps for Software Teams**. Bonus entries: **Best Agents** (Rovo agent with reusable actions) and **Best Teamwork Graph integration** (epic dependencies on other teams' work, read from Teamwork Graph).

## Video demo link

https://youtu.be/GrZcSh-ZFcM (2:45, public on YouTube)

## For judges: install and try it in 3 minutes

1. Open the installation link and install Pit Wall on a Jira site where you're an admin:
   https://developer.atlassian.com/console/install/9f613da2-c0aa-4e07-90f1-1657bd0bcca7?signature=AYABeDRCntdGed37lRaqRaKg7ckAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucByZzfVs0pxRzHMLiaLnUG5QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDENHCd%2By1OIfliWjfgIBEIA7sX7EZrGOl%2BturzbMxykl2Ku%2Fz8GNo8%2BUXCKoNkzAXAC%2BhjmYEtBaxUa6FchM7cAHUjaPptATk5AAafgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFg23A8a%2F6KR1zu9nd2SThLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMLBArhP60KC%2BIcEo9AgEQgDtS0QtHWpp23ZT5jcin03zf72C8O6n2YJt1SHtt%2BzGMiATEqpLqfCTsv1v8ZCfuCmoQraQR0rpCU2XbngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRV4p6gecmj6ngkHjDZz6sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzvrQZopfGd%2BDuxAAACARCAOxfGFxybrQI2zog4FtxZMGqD9rU%2BKTZxOVZnxj8KzYhxYc6qde8VtNcsij9AG0zv2%2Fsuf1LNI0l%2FubgcAgAAAAAMAAAQAAAAAAAAAAAAAAAAAE505Vl6t3nzP8ww%2B87kPJf%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKNmWo3PsJddn7nwiYfU8lXU2BB%2FxbgiAf2ktdD%2BAAaA7leICYt8UGo6380iJ1%2FwX%2BaLc3580m2EdBrcaaLsZ1YBlI%3D&product=jira
2. Open any Jira project → **Apps → Pit Wall** (project page).
3. **Project with epics and some finished work:** the wall loads your live race straight away.
   **Empty or new project:** press **Load demo race**. A banner shows you're in demo mode; everything works, nothing is written to your Jira. **Exit demo** returns to your live project.
4. The tour (3 steps) explains the screen. Then try:
   - **Find a way to make the date** (Strategy call): the cheapest move that makes the target date likely.
   - Click an epic → **garage** → **Box this epic → next sprint**: preview, confirm, then **Undo** in the toast.
   - **Replay** on the circuit: the last two weeks, day by day, with the radio calls from each day.
   - **Debrief**: a stakeholder update in plain business language, ready to copy.
5. **Rovo (optional, if your site has Rovo):** in Jira, click **Chat** in the top navigation → agent selector → **Browse agents** → **Race Engineer** → **Enable**, then ask "Are we going to make the release date?" In demo mode it answers about the demo race and never changes anything.

Rovo is a bonus layer: every feature above works in the app without it.

## The problem

Every release is a race against a date, and most teams drive blind. Engineering leads find out about a slip when it's already happened. Dates come from gut feel, a single "expected" date hides the risk, and nobody can say which epic is dragging the release or what cutting it would buy.

## Built with context

The answer to "will we make it?" is already in Jira, spread across the organisation's context: the epics that shape the release, the sprints the team committed to, months of created and resolved dates that show the real pace and how much scope keeps arriving, the blockers and reopened work that slow an epic down, and, through Teamwork Graph, the work in other teams' projects that an epic depends on. Nobody can hold all of that in their head on a Monday morning.

Pit Wall reads that context, simulates the release ten thousand times, and turns it into a decision: the chance of making the date, the one epic in the way, and the cheapest change that gets the date back. Every number comes from the team's own history, so a lead can commit to a date, or move it early, and ship with confidence instead of hope.

## Who it's for

Engineering leads, delivery managers and product owners running a release in Jira, who need to answer three questions every week: **will we make it, what's in the way, and what should we change.**

## What it does

- **Hero:** the chance of making the target date, in one number, with the finish window (P50 / P85 / P95) from 10,000 Monte Carlo simulations of the team's real weekly throughput and scope growth, and the single most urgent call.
- **Timing tower + circuit:** every epic is a car, ranked by progress. Three team-level gauges: **pace** (progress against the plan line), **tyre wear** (blockers and their age, reopens, scope added after the start) and **engine temp** (work-in-progress pressure). A ghost car drives the plan line.
- **Team radio:** rule-based alerts from the data, with optional voice.
- **Strategy call:** box (cut) epics or change capacity and the forecast reruns live. **Find a way to make the date** searches for the cheapest strategy that reaches 85% on time.
- **Act in one click:** box an epic from its garage: its open sprint work moves to the next sprint, with a preview, a confirmation and an undo.
- **Qualifying:** is this sprint's commitment realistic at the team's real pace?
- **Replay:** two weeks of race history, rebuilt from Jira dates on day one and kept by a daily snapshot.
- **Debrief:** a stakeholder update in plain language, plus an AI race report from Forge LLMs with a deterministic fallback.
- **Rovo Race Engineer:** an agent with 10 actions: forecast, risk radar, simulate strategy, find strategy, draft update, preview change, flag blocked, comment, move to next sprint, box epic. A write starts with the read-only preview, which returns a plain-English summary and a code; the write action only writes with that code, and Rovo's own confirmation card is the single confirmation.
- **Cross-team context (Teamwork Graph):** for each epic, the work it is blocked by or linked to, read from Teamwork Graph as the user. An epic held up by another team's open work gets a ⛓ chip in the tower, a line in its garage ("Linked: 1 open blocker in OPS") and a radio call to talk to that team early.
- **Demo race:** for empty projects, so anyone can try every feature in seconds without touching their data.

## Principles

- **Numbers come from deterministic code, never from the LLM.** The LLM only rephrases facts the engine produced; every number is computed and tested.
- **Team-level only.** No signal ranks or singles out a person. Engine temp measures how much work is in flight across the team, not who is slow.
- **Runs on Atlassian.** Forge functions, Forge storage and Forge LLMs; no external services, no data egress.
- **Safe writes.** Every write has a preview and an explicit confirmation, box has an undo, and demo mode refuses every write on the server.

## How it's built

- **Forge** (Node.js 22): Jira project page (Custom UI, React 18 + Vite), resolvers, a daily scheduled trigger, Forge storage (KVS), Forge LLMs, a `rovo:agent` and 10 `action` modules.
- **Clean layers:** a pure TypeScript domain (forecast, telemetry, strategy, optimiser, replay, radio, qualifying) shared by the UI, the resolvers and the Rovo actions, so all three always agree. Jira payloads are mapped to domain types at the edge.
- **Tests:** 405 unit tests (vitest) over the domain, the Jira mapping, paging limits, resolvers and Rovo actions.
- **Robustness:** typed failures with plain-language copy, an error boundary around every panel, loading skeletons, a 2,000-item / 12-second cap on big projects with an on-screen notice, keyboard shortcuts, reduced-motion support, and layouts checked at 1440, 1150 and 390 px.

## Scopes and why each is needed

| Scope | Used for |
|---|---|
| `read:jira-work` | Read the project's epics and work items (issue search with changelog), and the field list to find the Sprint field |
| `write:jira-work` | Rovo write actions after confirmation: add a "blocked" label, add a comment |
| `storage:app` | Race setup, daily telemetry snapshots, the per-project demo flag |
| `read:board-scope:jira-software`, `read:project:jira` | Find the project's boards, to find the next sprint |
| `read:sprint:jira-software` | List future sprints |
| `write:sprint:jira-software` | Box an epic (move its open sprint work to the next sprint) and undo it |
| `read:graph:issue:jira` | Teamwork Graph: the work each epic is blocked by or linked to (curated `jiraWorkItemHierarchy` query), read as the user |

Forge LLMs (`llm` module) words the race report. If it's unavailable, the report falls back to deterministic text.

## Known limits

- Rovo needs a site with Rovo enabled; the app is fully usable without it.
- Box an epic needs a board with a future sprint.
- Very large projects (over 2,000 work items) load the newest 2,000 and say so on screen.
- Teamwork Graph is a preview API. Installing an app with graph scopes needs an organisation admin, and a link added in Jira can take a few minutes to appear in the graph. Context is read for up to 12 epics, and only while someone has the page open (never from the daily trigger).

## What's next

Multi-team race control for leadership, forecast calibration from past snapshots against actual outcomes ("car setup"), a Confluence debrief page, and a Marketplace listing.
