# Pit Wall

**[▶ Watch the 2:45 demo](https://youtu.be/GrZcSh-ZFcM)**

[![Pit Wall demo video](https://img.youtube.com/vi/GrZcSh-ZFcM/maxresdefault.jpg)](https://youtu.be/GrZcSh-ZFcM)

**Race strategy for software delivery.** Pit Wall turns a Jira project into a live race: every epic is a car on track, a Monte Carlo engine forecasts when you'll cross the finish line, and a Rovo Race Engineer tells you when to box.

Built on Atlassian Forge for Codegeist 2026 (Apps for Software Teams).

![Pit Wall: chance of making the target date, finish window, timing tower, circuit, team radio, strategy call and qualifying](docs/screenshots/hero.png)

## What it does

- **Hero:** the chance of making the target date in one number, the finish window (P50 / P85 / P95) from 10,000 simulated races over the team's real weekly throughput and scope growth, and the single most urgent call.
- **Timing tower and circuit:** every epic is a car, ranked by progress, with three team-level gauges: **pace** (progress against the plan line), **tyre wear** (blockers and their age, reopens, scope added after the start) and **engine temp** (work-in-progress pressure). A ghost car drives the plan line.
- **Team radio:** rule-based alerts from the data, with optional voice.
- **Strategy call:** box (cut) epics or change capacity and the forecast reruns live. **Find a way to make the date** searches for the cheapest strategy that makes the target 85% likely.
- **Act in one click:** box an epic from its garage. Its open sprint work moves to the next sprint, with a preview, a confirmation and an undo.
- **Qualifying:** is this sprint's commitment realistic at the team's real pace?
- **Replay:** two weeks of race history, rebuilt from Jira dates on day one and kept by a daily snapshot.
- **Debrief:** a stakeholder update in plain language, plus a race report worded by Forge LLMs, with a deterministic fallback.
- **Rovo Race Engineer:** an agent with 10 actions: `forecast-release`, `risk-radar`, `simulate-strategy`, `find-strategy`, `draft-update`, `preview-change`, `flag-blocked`, `comment-on-issue`, `move-to-next-sprint` and `box-epic`. Writes need one confirmation. A read-only preview returns a plain-English summary and a code, the write action only writes with that code, and Rovo's own confirmation card is the only prompt.
- **Cross-team context:** Teamwork Graph shows the work in other projects each epic is blocked by or linked to, as a chip on the epic, a line in its garage and a radio call.
- **Demo race:** for empty projects, so anyone can try every feature in seconds without touching their data. Demo mode refuses every write on the server.

## Principles

- **Numbers come from deterministic code, never from the LLM.** The LLM only rephrases facts the engine produced.
- **Team-level only.** No signal ranks or singles out a person.
- **Runs on Atlassian.** Forge functions, Forge storage and Forge LLMs. No external services and no data egress. See [PRIVACY.md](PRIVACY.md).
- **Safe writes.** Every write has a preview and an explicit confirmation, and boxing an epic can be undone.

## Architecture

```mermaid
flowchart LR
  subgraph Jira["Jira (Forge)"]
    UI["Custom UI<br/>React 18 + Vite"]
    Rovo["Rovo Race Engineer<br/>10 actions"]
    Cron["Daily trigger"]
  end
  UI --> Resolvers["resolvers/"]
  Rovo --> Actions["actions/"]
  Cron --> Snap["triggers/"]
  Resolvers --> Svc["raceService"]
  Actions --> Svc
  Snap --> Svc
  Svc --> JiraAPI["jira/<br/>REST adapter"]
  Svc --> Store["storage/<br/>Forge KVS"]
  Svc --> LLM["llm/<br/>Forge LLMs"]
  Svc --> Domain["domain/<br/>pure TypeScript"]
  UI -. same code .-> Domain
```

`domain/` (forecast, telemetry, strategy, optimiser, replay, radio, qualifying) never imports Forge, so the UI, the resolvers and the Rovo actions share one engine and always agree. Jira payloads are mapped to domain types at the edge. More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
src/
  domain/      pure TypeScript engine (unit-tested)
  jira/        Jira REST adapter, paging limits, sprint lookup
  llm/         Forge LLMs adapter
  storage/     Forge KVS: race setup, daily snapshots, demo flag
  raceService  orchestration
  changes.ts   preview-then-confirm write handshake
  resolvers/   UI backend
  actions/     Rovo actions
  triggers/    daily telemetry snapshot
static/pit-wall/  React + Vite Custom UI
scripts/seed/     demo data generator
```

## Quality

- **405 unit tests** (vitest) over the domain, the Jira mapping, paging limits, resolvers and Rovo actions.
- Typed failures with plain-language copy, an error boundary around every panel, loading skeletons, and a 2,000-item / 12-second cap on big projects with an on-screen notice.
- Keyboard shortcuts (`?`), a 3-step first-run tour, tooltips for every racing term, reduced-motion support, and layouts checked at 1440, 1150 and 390 px.

## Try it

Judges: see [docs/SUBMISSION.md](docs/SUBMISSION.md) for the installation link and a 3-minute walkthrough. On an empty project, press **Load demo race**.

## Develop

```bash
npm install -g @forge/cli
forge login
npm run install:all
forge register            # writes your app id into manifest.yml
npm test                  # unit tests
npm run typecheck
npm run dev:ui            # UI with a mock race at http://localhost:5173
npm run deploy            # builds the UI, then forge deploy
forge install             # pick your Jira site
```

Open any Jira project, then **Apps → Pit Wall**.

## Demo data

Forecasts need history, and Jira can't backdate it. `scripts/seed/seed-demo.mjs` creates a realistic project (`init`) and advances it one work day at a time (`tick`, scheduled with GitHub Actions).

## License

All rights reserved.
