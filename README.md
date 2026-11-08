# Pit Wall

**Race strategy for software delivery.** Pit Wall turns a Jira project into a live race: every epic is a car on track, a Monte Carlo engine forecasts when you'll cross the finish line, and a Rovo race-engineer agent tells you when to box.

Built on Atlassian Forge for Codegeist 2026.

## What it does

- **Timing tower:** every epic ranked by progress, with pace, tyre wear (blockers, reopens, scope churn) and engine temperature (WIP pressure, team-level only).
- **Circuit view:** epics positioned on track by progress to release.
- **Finish forecast:** 10,000 simulated races from your real throughput history → P50 / P85 / P95 dates and the probability of hitting your target.
- **Strategy calls:** "what if we cut this epic / add 20% capacity?" Compare forecasts side by side.
- **Team radio:** rule-based alerts with optional voice playback.
- **Race Engineer agent (Rovo):** ask "are we going to make it?" in natural language. Its actions (`forecast-release`, `risk-radar`, `simulate-strategy`) are reusable by any Rovo agent.
- **Runs on Atlassian:** LLM calls use Forge LLMs. No data leaves the Atlassian platform.

## Architecture

```
src/
  domain/      pure TypeScript: forecasting, telemetry, strategy, radio (unit-tested)
  jira/        Jira REST adapter
  graph/       Teamwork Graph adapter
  llm/         Forge LLMs adapter
  storage/     Forge KVS (config + daily snapshots)
  raceService  orchestration
  resolvers/   UI backend
  actions/     Rovo actions
  triggers/    daily telemetry snapshot
static/pit-wall/  React + Vite Custom UI
scripts/seed/     demo data generator
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Getting started

```bash
npm install -g @forge/cli
forge login
npm run install:all
forge register            # writes your app id into manifest.yml
npm test                  # domain tests
npm run dev:ui            # UI with a mock race at http://localhost:5173
npm run deploy            # builds UI + forge deploy
forge install             # pick your Jira site
```

Open any Jira project, then **Apps → Pit Wall**.

## Demo data

Forecasts need history, and Jira can't backdate it. `scripts/seed/seed-demo.mjs` creates a realistic project (`init`) and advances it one work day at a time (`tick`, scheduled via GitHub Actions).

## License

All rights reserved.
