# Pit Wall — Architecture

## Layers

```
            ┌──────────────── Entry points ────────────────┐
            │ resolvers/ (UI)  actions/ (Rovo)  triggers/  │
            └───────────────────────┬──────────────────────┘
                                    │
                              raceService.ts  (orchestration)
                                    │
     ┌──────────────┬───────────────┼───────────────┬──────────────┐
  jira/client   graph/teamworkGraph*  llm/raceEngineer  storage/snapshots
     │                                                    
     └──────────────────► domain/  (pure, no Forge imports, shared with UI)
                          forecast · telemetry · strategy · radio · config · mockRace
```

**Rule:** `domain/` never imports Forge packages. That keeps the maths testable with plain vitest and lets the UI reuse it for local mock mode.

## Data flow

1. Jira REST (`/rest/api/3/search/jql`, with changelog) → `WorkItem[]` + `Epic[]`
2. `weeklyThroughputFrom()` → weekly completed counts
3. `computeCarTelemetry()` → per-epic pace, tyre wear, engine temp, state
4. `monteCarloForecast()` → distribution of finish weeks → `toDatedForecast()`
5. `generateRadioCalls()` → deterministic alerts
6. Optional: `writeRaceReport()` rephrases facts via Forge LLMs (never invents numbers)

## Signals

| Signal | Inputs | Meaning |
|---|---|---|
| Pace | share done ÷ share of time elapsed | 1.0 = on pace |
| Tyre wear (0–100) | open blockers, blocker age, reopens, items added after race start | degradation |
| Engine temp (0–100) | WIP per person on the epic, concentration of open work | overload risk (team-level only) |
| State | thresholds on the above | green / amber / red |

## Forecasting

A Monte Carlo simulation over historical weekly throughput (sampled with replacement), with optional scope growth and a capacity multiplier. It's seeded, so results are reproducible, and the strategy comparison uses the same seed for both the baseline and the scenario.

## Platform constraints

- Teamwork Graph API: preview, user context only (`api.asUser().requestTeamworkGraph`). Not callable from scheduled triggers. *The adapter is kept but not wired in: cross-team dependencies were cut for this release because the scope they need is restricted.
- Forge LLMs: preview; requires the `llm` manifest module (major version bump).
- `@forge/bridge` throws outside a Jira iframe, so the UI imports it lazily and falls back to mock data.

## Race setup

Each project stores a `RaceConfig` in KVS: race start ("lights out"), target date and the throughput window in weeks. `domain/config.ts` owns the rules. The settings panel validates as you type, and the `saveConfig` resolver re-validates with the same code, copying only known fields. Saving a setup also registers the project for the daily snapshot.
