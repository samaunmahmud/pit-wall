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
| **Hero** | On-time %, verdict, forecast range vs target, the most urgent call | Raised surface, display type, the only place with large numbers |
| **Live** | Timing tower, circuit, team radio | Panels in the first row, above the fold from 1150px up |
| **Analysis** | Forecast distribution, qualifying, strategy | Second row; quieter titles, denser content |

Rules:
- One headline per screen. Nothing else uses display size.
- Panels differ by role. Live panels get a stronger top edge and title; analysis panels stay quieter.
- Empty space is a bug at laptop widths. If a panel is mostly empty, shrink it or give its space to something else.

## 3. Type

System fonts only: Forge's content security policy blocks web fonts, and we don't use trademarked typefaces.

- **Sans** (`--sans`, the system UI font) for everything that is words: names, labels, titles, body, buttons.
- **Mono** (`--mono`) **only for numbers in tables and dates** where columns must line up. Never for words or titles.
- Display numbers (the hero %) use the sans at heavy weight with `tabular-nums`; it looks sharper than a large monospace.
- All numbers use `font-variant-numeric: tabular-nums`, so ticking values don't jitter.

| Token | Size / weight | Use |
|---|---|---|
| `--fs-display` | 64px / 800, -0.04em | Hero on-time % (40px on phones) |
| `--fs-xl` | 22px / 700 | Key figures inside panels (qualifying chance, days gained) |
| `--fs-lg` | 16px / 650 | Hero verdict, dialog titles |
| `--fs-md` | 13.5px / 500 | Body, epic names, radio messages |
| `--fs-sm` | 12px / 500 | Secondary text, captions |
| `--fs-xs` | 10.5px / 650, +0.06em, uppercase | Micro-labels only (column heads, "P85", "ON-TIME") |

Case and spacing:
- **Sentence case** for names, titles, buttons and body ("Timing tower", "Race setup").
- **Uppercase** only for micro-labels at `--fs-xs` and for radio priorities ("BOX BOX"), which are callsigns.
- Letter-spacing is at most +0.06em, on micro-labels only. Everything else is 0, or negative at display size.
- The wordmark "Pit Wall" is 17px / 800 with slightly tight tracking, beside a solid mark. No spaced-out caps.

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
- Red BOX alerts **pulse gently**: a 2.4s ease-in-out breathe of glow and opacity. Never a hard blink.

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

- **Hero strip:** the on-time % in display type, coloured by band (80% and 50%, the same bands as the radio and the stakeholder update), and a one-line verdict ("10% chance of making 19 Dec. Box box."). Next to it, a forecast timeline: P50 to P95 as a range, P85 marked, the target as a flag, and the slip drawn as a gap between target and P85. Then the most urgent radio call: highest priority first, preferring a call about a specific epic, because that's an actionable problem.
- **Timing tower:** position, a status bar, the epic name in sans with its key, % done, pace with ▲ (at or above plan) or ▼ (below), and tyre and temp as mini gauges with their number. Non-green rows also carry a word ("Watch", "Box").
- **Circuit:** a generic hand-drawn circuit with corners, a long main straight and a pit lane. It is not based on any real track. Cars sit on the racing line as glowing markers with a short trail, and each has a number-plate chip ("PIT-3") with a status-coloured edge. Tied cars use the staggered grid from `layoutTrack`. Chips are drawn in circuit units, so they would shrink with the panel; the circuit measures its rendered width and grows them so chip text never drops below 10.5px on screen. On the circuit, tie gaps scale with chip width, and a nudge pass slides labels outward on tight bends until nothing touches.
- **Forecast chart:** drawn at its container's real pixel size, so it fills the panel and its labels stay legible at any width.
- **Radio:** callsign-style priority, epic key, message. BOX calls get the alert edge and pulse.

## 9. Don'ts

- No F1, FIA or team names, logos, liveries or fonts. Generic racing language only.
- No web fonts or external assets (Forge CSP).
- No ranking or singling out of people. All load signals are team-level.
- No colour-only meaning, no motion without a reduced-motion path, no new focus traps.
