# Finish plan: Codegeist 2026

Written Wed 16 Dec 2026. Deadline Tue 22 Dec, 20:00 GMT. **Our target: submitted Sun 20 Dec, 18:00 GMT.** Feature freeze Fri 18 Dec, 23:59.

North star: a team lead opens Jira and within 10 seconds knows whether the release will make it, why not, and what to do, and can act in one click.

## 1. Current state

### Commits since 2 Dec
| Commit | Change |
|---|---|
| c84f4e3 | Scope growth counts only items created after the race start |
| 0ffe815 | Automatic race start: later of first issue and today − 12 weeks, editable in race setup |
| f610efc | "No finish in sight" when most simulated races never finish; the horizon is never shown as a date |
| 539a5f5 | Partial oldest week scaled by its days of data, dropped under two days |
| 18f2898 | Work-concentration signal skipped when one person or nobody holds the open work |
| aab2667 | Seed: demo release "Release 1.0" (29 Jan 2027); every story joins it |

Nothing has been committed since 2 Dec. The seed tick has run daily in CI (latest 16 Dec, all green).

### Deployments
- **Development:** v3.2.0 = `main` (aab2667), installed on samaun-pitwall.atlassian.net (Jira), up to date.
- **Production:** environment exists, **never deployed**, no installations. Staging is unused.
- **Tests:** 335 passing (26 files). Typecheck, build and lint were green at the last deploy.

### Features
| Feature | Status |
|---|---|
| App loads in PIT, Jira field mapping, sprint read | LIVE-VERIFIED (2 Dec) |
| Forecast fixes A–E (scope growth, auto start, no finish in sight, partial week, concentration guard) | LIVE-VERIFIED in numbers (diagnostic run on 2 Dec); UI not re-opened since |
| Hero strip: on-time %, finish window, engineer's call, scrubber (W1) | BUILT-UNVERIFIED in Jira |
| Timing tower, circuit with cars and ghost plan line, radio feed, telemetry trace | BUILT-UNVERIFIED in Jira |
| Strategy what-if: cut epics, capacity −20..+20, days gained per epic | BUILT-UNVERIFIED |
| Strategy optimiser, "Find a way to make the date" (W2) | NOT STARTED |
| Race replay from daily snapshots (W3) | BUILT-UNVERIFIED (needs snapshots in KVS; empty on a fresh install) |
| Epic garage drawer with signals, next steps, Jira links | BUILT-UNVERIFIED (router.open inside the iframe unverified) |
| Act in one click from the drawer: preview → confirm → toast → undo (W4) | NOT STARTED (the UI has no write path) |
| Qualifying (sprint over-commitment) | BUILT-UNVERIFIED |
| Debrief: stakeholder update + AI race report (llm/fallback) | BUILT-UNVERIFIED |
| Race setup (dates, window, blocked rules, commitment, auto start) | BUILT-UNVERIFIED |
| Keyboard shortcuts + help sheet, reduced motion | BUILT-UNVERIFIED in Jira |
| Voice radio (speech synthesis) | BUILT-UNVERIFIED in the iframe |
| Rovo Race Engineer + 4 read actions | BUILT-UNVERIFIED |
| Rovo write actions: flag blocked, comment, move to next sprint (preview → code → write) | BUILT-UNVERIFIED |
| Daily snapshot trigger | BUILT-UNVERIFIED (assumed running since the 2 Dec open) |
| Demo race for empty sites | NOT STARTED (mock mode exists for local design only) |
| React error boundaries | NOT STARTED |
| Light/dark themes | NOT STARTED: ship the one dark theme |
| First-run tour, term tooltips | NOT STARTED |
| Teamwork Graph | NOT STARTED (`read:graph:jira` is a restricted scope) |
| Confluence debrief, MCP, Marketplace, epic issue panel, plain-language toggle | NOT STARTED |

## 2. Work items, classified

Hours are my working hours. Samaun's time goes only into checkpoints.

### Phase 1: the judge path (Wed 16 – Thu 17)
| # | Item | Class | Hours |
|---|---|---|---|
| 1.1 | Scopes: drop `read:jira-user` (assignee ids come with issue search under `read:jira-work`; verify on dev first) | MUST | 1 |
| 1.1 | Production deploy, distribution steps from the Forge docs, install link | MUST | 2 |
| 1.2 | Demo race: empty state → "Load demo race", DEMO DATA banner + Exit demo, full UI on deterministic data, writes preview-only, Rovo answers about the demo race and says so | MUST | 7 |
| 1.2 | Demo story: about 50% on-time, one clearly troubled epic, a strategy that saves the date | MUST | 2 |
| 1.4 | Live PIT story: re-check numbers today, set the target so on-time is 40–60%, calm the pace rule so gauges aren't mostly red | MUST | 3 |
| 1.5 | Rovo: availability check, live action test, payload fixes, system prompt + 4 starters | MUST | 3 |
| 1.6 | Error boundaries per panel; typed failures everywhere; break-it pass (empty fields, 2,000 issues / 30 epics mock, slow network, no permission, demo↔live) | MUST | 4 |
| 1.3 | Clean-site test on a second empty dev site (empty project, then a few manual issues) | MUST | 2 + fixes |

### Phase 2: four wow moments (Thu 17 – Fri 18)
| # | Item | Class | Hours |
|---|---|---|---|
| W1 | Hero polish: huge on-time %, finish vs target on a mini timeline, single urgent call | MUST | 2 |
| W2 | Optimiser: cheapest strategy (fewest cuts, then smallest capacity change) that reaches the target confidence; apply → forecast animates | MUST | 5 |
| W3 | Replay: rebuild past days from Jira history (created/resolved dates) when snapshots are missing, so it works on day one; smooth playback; radio calls on their day | MUST | 4 |
| W4 | Drawer "Box this epic → next sprint": resolver + preview → confirm → toast → undo (moves back); demo mode = preview only; Rovo does the same for an epic key | MUST | 5 |
| — | Teamwork Graph blue flag | **CUT** | — |
| — | Epic issue panel | **CUT** | — |
| — | Plain-language toggle | **CUT** (plain-English tooltips cover the need) | — |

Teamwork Graph is cut now, not on Thursday night: the broad scope is restricted, the granular one may need allowlisting, and Phase 1 + 2 won't be green by the end of Thursday. Half a graph feature would cost more in risk than the bonus is worth.

### Phase 3: design finish (Fri 18)
| Item | Class | Hours |
|---|---|---|
| 3-second test on every screen, hierarchy fixes | MUST | 2 |
| Consistency audit: type and spacing scale, components, hard-coded colours | MUST | 2 |
| Widths 1150 / 1440 / 390 | MUST | 1 |
| Motion + reduced motion | MUST | 1 |
| Tooltips for racing terms, 30-second first-run tour (3 steps) | MUST | 3 |
| Accessibility for the four wow moments | MUST | 1 |
| Before/after screenshots | MUST | 0.5 |

### Phase 4: submission (Fri 18 – Sat 19)
| Item | Class | Hours |
|---|---|---|
| docs/SUBMISSION.md (incl. scope justification, judge install steps) | MUST | 2 |
| README with hero shot, Mermaid architecture, install, demo note, test count | MUST | 1.5 |
| docs/DEMO_SCRIPT.md, 4:30, word-for-word voice-over, shot list, checklist | MUST | 1.5 |
| 5 gallery screenshots at 1920×1080 | MUST | 1 |
| Secret scan of git history before going public | MUST | 0.5 |
| Marketplace listing, MCP, Monday briefing, Confluence debrief, light theme | **CUT** | — |

Total MUST ≈ 62 hours across Wed evening to Sat.

### Defaults I've chosen (Samaun can overrule at a checkpoint)
- **One theme (dark).** Light/dark is not built and won't be started.
- **"Box this epic"** moves the epic's open child issues that sit in the active sprint into the next sprint, in batches of 50 (agile API limit). Undo moves the same issues back to the sprint they came from.
- **Optimiser target:** on-time ≥ 85% (the app's "safe" bar), cheapest first: one epic cut, then capacity +10/+20, then two cuts.
- **Demo mode** is a per-project flag in app storage, so the UI and the Rovo actions agree. The server refuses every write while it's on.
- **PIT moves to the production install** at Checkpoint A (Forge allows one environment of an app per site: verify in the docs). Snapshots don't carry across installs, which is why W3 rebuilds history from Jira.

## 3. Risks, ranked
1. **Rovo isn't available on the judge's site, or ours** (edition, or Rovo not activated). Mitigation: every wow moment works in the UI without Rovo; the submission states Rovo as optional; I'll check our site's status at Checkpoint A.
2. **Fresh production install loses history.** KVS snapshots and race setup are per install, so replay and trends start empty. Mitigation: rebuild history from Jira (W3); re-enter the PIT target date after the switch.
3. **Distribution/install link blockers** (personal-data declaration, Forge LLM or scopes needing billing, admin consent on the judge's site). Mitigation: done first (1.1), tested on a second clean site at Checkpoint A, with the LLM fallback in place.
4. **Demo mode leaking a write to a real Jira.** Mitigation: the server checks the flag before every write, with tests.
5. **Live numbers drift daily** (the seed tick changes them), so the video story could break on recording day. Mitigation: re-tune the target on Sat morning and note it in the script checklist.
6. **Large projects:** 2,000 issues = 20 paginated calls in one resolver against the 25 s limit. Mitigation: a mock load test plus a cap, with a notice if hit.
7. **Samaun's limited time:** checkpoints prepared to under 20 minutes each; everything else is autonomous.
8. **Making the repo public:** scan history for secrets first; only with Samaun's go-ahead.

## 4. Schedule
- **Wed 16 (evening):** this plan; 1.1 scopes + production deploy + distribution steps; start 1.2 demo race.
- **Thu 17:** finish 1.2, then 1.4, 1.6, 1.5. **Checkpoint A** (evening): console sharing + link, second clean site, Rovo enablement, edition check, PIT → production; then 1.3 fixes.
- **Fri 18:** W1–W4, Phase 3 design finish. **Checkpoint B** (evening). Feature freeze 23:59.
- **Sat 19:** Phase 4 package, final production deploy, data state for recording. **Checkpoint C** (video).
- **Sun 20:** **Checkpoint D**: Devpost form, submit by 18:00 GMT. Production is then frozen.

## 5. Progress

### Wed 16 Dec (evening)
- Done and pushed: demo race (1.2), optimiser (W2), box an epic with preview, confirm and undo (W4, UI + Rovo), replay that rebuilds history from Jira and plays radio calls on their day (W3), panel error boundaries (1.6), day-resolved forecast, telemetry fixes for single-assignee projects and unstarted epics, `read:jira-user` dropped, Rovo prompt and starters rewritten (1.5, offline part).
- Tests: 370 passing.
- Deployed: development v4.2.0; production v2.2.0 (first production deploy, not installed yet).
- Waiting on Checkpoint A: install link, edition and Rovo check, second clean site, PIT moved to the production install, then the in-Jira checks (1.3, 1.5 live).
