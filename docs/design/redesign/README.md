# Redesign exploration

Two directions for the next version of the Pit Wall screen, designed in Figma: <https://www.figma.com/design/4YxvMkXHfxcOkH7sS08koo>.

Both use the existing tokens from `static/pit-wall/src/styles.css`. Headings are set in Space Grotesk and numbers in JetBrains Mono. Both fonts are open-licensed and will be bundled with the app, so no external font requests are needed.

## Foundations

![Foundations](foundations.png)

The tokens as Figma variables, the text styles, and the shared components: tag, button, radio call and timing tower row.

## A · Broadcast

![Direction A](direction-a-broadcast.png)

Keeps the current layout and fixes its weak spots:

- The hero folds the forecast into a compact finish-window strip (target, P50, P85, P95 and the gap in days), with the most urgent call beside it.
- Timing tower rows show pace, tyre and temperature as labelled gauges.
- The circuit is larger, with readable car labels and a telemetry strip for the selected epic.
- Team radio no longer repeats the call shown in the hero.

## B · Finish line

![Direction B](direction-b-finish-line.png)

A bolder layout built around one question:

- The hero asks "Will we make the target date?" and answers in one word, with finish-date cards beside it.
- The tower and the circuit merge into a single full-width lane chart: each epic is a car racing towards the chequered flag.
- The three most urgent radio calls sit in one strip above the lanes.

## Shared by both

- **Strategy call:** epics are listed by name with the days each would gain if boxed. Capacity is a −20% to +20% control. The before/after result shows on-time chance, P85 and the gap.
- **Qualifying:** a commitment bar showing safe, likely and committed counts.
- **Dates:** one format everywhere (e.g. 21 Jan).

The strategy numbers in these mock-ups are illustrative. Showing days gained per epic needs one extra simulation per epic in the engine.
