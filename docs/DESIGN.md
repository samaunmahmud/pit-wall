# Pit Wall design system

Pit Wall should feel like a live race broadcast and a pit-wall timing screen: lit up, confident and calm under pressure. It is not a SaaS dashboard. The racing theme is the interface; the numbers underneath are real and deterministic.

Tokens live in `static/pit-wall/src/styles.css` (`:root`). Use them, never raw colours.

## 1. The 3-second test

Anyone glancing at the screen must be able to answer three questions in three seconds:

1. **Will we make it?** The hero on-time percentage and its verdict.
2. **What's the biggest problem?** The most urgent radio call, shown beside the verdict.
3. **What do we do?** That call's recommendation, then the red rows in the timing tower.

If a change makes any of these slower to find, it's the wrong change.

## 2. Hierarchy

There are three levels, and every element sits on one of them.

| Level | What | Treatment |
|---|---|---|
| **Hero** | On-time %, likely finish vs target, the finish-window histogram, the engineer's call | Raised surface, display type, the only place with large numbers |
| **Live** | Timing tower, circuit, team radio | Panels in the first row, above the fold from 1150px up |
| **Analysis** | Strategy call, qualifying | Second row; quieter titles, denser content |

Rules:
- One headline per screen. Nothing else uses display size.
- Panels differ by role. Live panels get a stronger top edge and title; analysis panels stay quieter.
- Empty space is a bug at laptop widths. If a panel is mostly empty, shrink it or give its space to something else.

## 3. Type

Two bundled, open-licensed fonts (SIL OFL, files and licences in `static/pit-wall/src/fonts`). They are self-hosted in the UI build, so Forge's content security policy needs no external font permission. No trademarked typefaces.

- **Sans** (`--sans`, Space Grotesk) for everything that is words: names, labels, titles, body, buttons.
- **Mono** (`--mono`, JetBrains Mono) for numbers, dates and small uppercase tags (state, source, radio callsigns). Never for sentences or titles.
- Display numbers (the hero %, the qualifying %) use the mono at 700.
- All numbers use `font-variant-numeric: tabular-nums`, so ticking values don't jitter.

| Token | Size / weight | Use |
|---|---|---|
| `--fs-display` | 84px / 700 mono, -0.06em | Hero on-time % (48px on phones) |
| `--fs-xl` | 22px / 700 | Key figures inside panels (qualifying chance, days gained) |
| `--fs-lg` | 16px / 650 | Dialog titles (the hero verdict is 26px / 700) |
| `--fs-md` | 13.5px / 500 | Body, epic names, radio messages |
| `--fs-sm` | 12px / 500 | Secondary text, captions |
| `--fs-xs` | 12px / 650, +0.04em, uppercase | Micro-labels only (column heads, "P85", "ON-TIME") |

Case and spacing:
- **Sentence case** for names, titles, buttons and body ("Timing tower", "Race setup").
- **Uppercase** only for micro-labels at `--fs-xs` and for radio priorities ("BOX BOX"), which are callsigns.
- Letter-spacing is at most +0.06em, on micro-labels only. Everything else is 0, or negative at display size.
- The wordmark "Pit Wall" is 17px / 800 with slightly tight tracking, beside a solid mark. No spaced-out caps.

Data numbers (tower pace, gauges, finish-window dates) are at least 13px; nothing on the wall is smaller than 12px, so it reads in a 1080p recording.

## 4. Spacing

A 4px base: `--sp-1` 4, `--sp-2` 8, `--sp-3` 12, `--sp-4` 16, `--sp-5` 20, `--sp-6` 24, `--sp-8` 32.

- Panel padding: 14px on desktop, 12px on phones.
- Grid gap: 12px on desktop, 8px on phones. The page gutter matches the gap.
- Tower rows: 44px tall, so a full field of six fits beside the circuit.

## 5. Colour roles

| Role | Token | Use |
|---|---|---|
| Base | `--bg-0` | Page, with a faint grid texture |
| Panel | `--bg-1` → `--bg-2` | Panel gradient |
| Raised | `--bg-3` | Hero strip, hover, dialogs |
| Selected | `--bg-4` | Selected row or car |
| Text | `--text`, `--text-2`, `--text-3` | Primary, secondary, tertiary. `--text-3` is the dimmest colour allowed for text (AA on every surface) |
| Telemetry | `--accent` (cyan) | Interactive, selected, neutral data (forecast bars before target) |
| Signal | `--ok`, `--warn`, `--alert` | Meaning only: on track / watch / box |

Signal rules:
- Signal colours mean status and nothing else. Never use them for decoration.
- **Never colour alone.** Every coloured state also has a word, a shape (▲ ▼) or a position.
- **Gauges agree with rows.** A tyre or temperature gauge is coloured by that channel's own limits, the same limits the row state uses (`TELEMETRY_LIMITS` in `domain/telemetry.ts`). A row takes the worst of its signals, so a gauge can be calmer than its row (for example, red because of pace while tyres are fine) but never louder. The tower legend says so.
- Contrast: WCAG AA for all text (4.5:1 for body, 3:1 for 18px+ and bold 14px+).

## 6. Elevation and glow

| Level | Surface | Edges | Shadow |
|---|---|---|---|
| 0 Base | `--bg-0` + 24px grid texture at 2.5% opacity, soft cyan radial wash at the top | none | none |
| 1 Panel | vertical gradient `--bg-2` → `--bg-1` | 1px `--edge` and a 1px inner top highlight | `--shadow-1` |
| 2 Raised | `--bg-3` gradient | `--edge-strong`, plus a status-coloured top or left edge | `--shadow-2` |

Glow rules:
- Glow is for **live** and **alert** things only: the car markers, the hero % when it's red or amber, BOX radio calls, and the selected car.
- One glow colour per element, from its signal colour, at 25–40% opacity.
- Red BOX alerts **pulse gently**: a 2.4s ease-in-out breathe of glow and opacity. Never a hard blink. Only the hero's state tag, the engineer's call and box cars on the circuit pulse; tower rows and radio cards stay still, so the eye goes to the hero first.

## 7. Motion

| What | How | Duration |
|---|---|---|
| Hover and focus | colour and background | 120ms |
| State change | colour, border, width | 240ms ease-out |
| Numbers | tick from the old value to the new | 700ms ease-out |
| Cars | glide along the track itself, from the start line on load | 1200ms ease-out |
| Panels | fade and rise 6px, staggered 50ms apart, on load | 420ms ease-out |
| Box alerts | breathe | 2.4s loop |

- Motion explains change. It never decorates a still screen, except the BOX pulse, which is an alarm.
- **`prefers-reduced-motion: reduce` turns all of it off.** Numbers and cars jump straight to their values, and pulses stop. Hooks check the media query; CSS has a global kill switch.

## 8. Components

- **Hero strip:** the on-time % in display type, coloured by band (80% and 50%, the same bands as the radio and the stakeholder update), with a state tag ("Box box · off track"). The headline gives the likely (P85) finish against the target in words ("Likely finish 21 Jan — 4 weeks after target"). Under it, the finish window: the forecast histogram as one bar per week from today, green when that week makes the target and red when it doesn't, the target-to-P85 slip boxed and labelled, and Today/Target/P50/P85/P95 on the axis (less important labels drop out when they'd collide). The axis stops four weeks past P95 so a long tail can't squash it. The finish window is also a slider: pointing at a week (or arrowing along it when focused) dims the weeks after it and reads "62% by 12 Jan", the cumulative chance over the same histogram and week-to-date rule as the on-time %. On the right, the engineer's call: the most urgent radio call, with "Simulate the cut" for a box call about an epic and a button into that epic's garage.
- **Strategy call:** one card per epic with open work, sorted by the days it would gain if boxed alone (one extra simulation per epic, same seed as the race, so differences are real; whole weeks). Capacity is a −20% to +20% segmented control. Every change re-runs the simulation; the result row shows on-time chance, P85 finish and gap to target as before → after. "Simulate the cut" in the hero boxes that epic here.
- **Qualifying:** the chance in display mono with the verdict tag, a commitment bar in three zones (green to the safe 85% count, amber to the likely 50% count, red beyond), each edge labelled with its number, and the summary as the engineer's note.
- **Timing tower:** position, a status bar, the epic name in sans with its key, % done, pace with ▲ (at or above plan) or ▼ (below), and tyre and temp as mini gauges with their number. Rows that need attention carry a small sentence-case state tag under the name ("Watch" amber, "Box" red); on-track rows show only their key, since the green bar and car already say it (screen readers still hear "On track"). A ⛓ chip marks Teamwork Graph links: muted for linked work, amber with the project key when another team's open work blocks the epic.
- **Circuit:** a generic hand-drawn circuit with corners, a long main straight and a pit lane. It is not based on any real track. Cars sit on the racing line as glowing markers with a short trail, and the selected car and cars to box carry a number-plate chip ("PIT-3") with a status-coloured edge; the rest show theirs on hover or focus, so the circuit reads cleanly in a screenshot. Tied cars use the staggered grid from `layoutTrack`. A ghost car (dashed outline, no state colour, label "Plan 51%") drives the plan line: the share of race time gone, which is where an epic at pace 1.00 would be. It joins `layoutTrack` like a car so its label dodges the chips; a lap marker right beside it is hidden. The garage turns the same line into "5 items behind the plan line". **Replay** (header button or `p`) plays the last two weeks of daily snapshots on the circuit, one day every 0.9s, cars gliding between days and the ghost moving with the date, then stops on today; a slider scrubs days, a "Replay" tag in the header makes it impossible to mistake for live, and "Back to live" leaves. Chips are drawn in circuit units, so they would shrink with the panel; the circuit measures its rendered width and grows them so chip text never drops below 12px on screen. On the circuit, tie gaps scale with chip width, and a nudge pass slides labels outward on tight bends until nothing touches.
- **Radio:** callsign-style priority, epic key, message. BOX calls get the alert edge and a faint red wash, without a pulse. The feed leaves out what the hero already says: the engineer's call and the whole-race forecast call.
- **Garage:** a drawer from the right with the state colour on its edge. One epic opened up: the state and the signals driving it, a done / in progress / to do bar, every signal worst first with its value and a one-line reason (a signal never reads worse than its car), tyre wear split by cause in gauge points (adds up to the tyre gauge), up to three next steps, "Simulate the cut", and site-relative links into Jira (open work by JQL, the epic). Opened from the hero call, the trace's Garage button, clicking a selected tower row, or `g`.
- **Keyboard:** single keys (`j`/`k` or ↓/↑ epics, `g` garage, `c` simulate cut, `p` replay, `d` debrief, `s` setup, `r` refresh, `?` help). One list drives both the handler and the help sheet. Shortcuts stay quiet while typing, inside dialogs, and arrows stay with whatever control has focus.
- **Cars:** one generic open-wheel car drawn for this app (`RaceCar.tsx`), never a real team, series or livery. Top-down it rides the circuit, rotated to the direction of travel, with the body in the state colour; in a rounded tile it is each epic's avatar in the tower and the garage. Side-on, as faint line art in the hero's tone with moving speed lines, it sits behind the hero as atmosphere: low opacity and masked at both ends so it never competes with the numbers. Speed lines stop with reduced motion. People never get avatars: the wall is team-level only.

## 9. Don'ts

- No F1, FIA or team names, logos, liveries or fonts. Generic racing language only.
- No externally hosted fonts or assets (Forge CSP). Fonts are bundled.
- No ranking or singling out of people. All load signals are team-level.
- No colour-only meaning, no motion without a reduced-motion path, no new focus traps.
