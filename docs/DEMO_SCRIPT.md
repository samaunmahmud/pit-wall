# Demo video script (target 4:30, hard limit 5:00)

Recorded at 1440×900 (or 1920×1080), Jira in a clean browser profile, notifications off, cursor highlight on.
Numbers in [brackets] drift with the daily seed tick: read them off the screen on recording day and say what you see.

## Recorded: 18 Dec 2026

Final cut: 2:45, live screen recording with voice-over, public at https://youtu.be/GrZcSh-ZFcM. The shot list below is the plan; these are the live numbers on screen in the recording:

- **Hero (PIT, target 29 Jan 2027):** 80% on time, likely finish 31 Jan (P85 31 Jan, +2 days).
- **Find a way to make the date:** box Fraud signals (PIT-78) → 100% on time, P85 20 Jan.
- **Rovo (Forge demo site, demo race):** 48% on time, P85 5 Feb; box DEMO-1 → 100%.
- **Box:** shown as the preview and then Cancel. Nothing was moved in Jira on camera.

## Before recording: checklist

- [ ] Production build installed on PIT (the page title has no "(DEVELOPMENT)")
- [ ] Race setup on PIT: target **29 Jan 2027**, saved in Race setup so it is stored and the hero shows no "auto" line (18 Dec, engine on live PIT data: 58% on time, P85 2 Feb, +4 days). Record screenshots and video on Saturday, after Friday's seed run: the seed job runs on weekdays only, so the numbers hold over the weekend
- [ ] Confirm hero = 29 Jan / ~58% before recording
- [ ] Teamwork Graph context visible on PIT: ⛓ OPS chip on Mobile checkout (PIT-49, blocked by OPS-1) and the "Linked: 1 open blocker in OPS" line in its garage. If it doesn't show, cut those lines from shot 5
- [ ] Note the epic the optimiser picks on PIT (the hero said box PIT-49 and PIT-28 on 17 Dec) and its result
- [ ] A future sprint exists on the PIT board (for Box + Undo)
- [ ] Tour already seen in this browser (or record it on purpose in shot 3)
- [ ] Rovo shot (9) is recorded on the **Forge demo site** one-atlas-v1f9z.atlassian.net, project **EMPTY** with the demo race loaded (samaun-pitwall is a free developer site with no Rovo Chat). Race Engineer enabled there and tested once before recording. Everything else is recorded on samaun-pitwall (live PIT data)
- [ ] Second, empty site open in another tab for the demo-race shot
- [ ] Voice radio muted unless it's the voice shot

## Shot list and voice-over

**1. Hook (0:00–0:20)**: the wall on PIT, hero in red, engineer's call visible.
> "Every release is a race against a date, and most teams drive it blind, even though the answer is already sitting in Jira's context. This is Pit Wall: race strategy for your Jira project."

**2. Problem (0:20–0:40)**: slow push in on the hero number.
> "Leads find out about a slip when it's already happened. A single 'expected' date hides the risk. Pit Wall answers three questions in ten seconds: will we make it, what's in the way, and what should we change."

**3. The hero (0:40–1:15)**: point at the percentage, drag across the finish window.
> "This number is our chance of making the 29th of January: [58] percent. It isn't a guess. Pit Wall replays the team's real weekly throughput ten thousand times, with scope growth, and counts how many races finish in time. Drag across the window and you get the odds for any week. P85, the date I'd actually commit to, is [the 2nd of February]."

**4. Telemetry (1:15–1:55)**: tower, then the circuit with the ghost car, hover a gauge tooltip.
> "Every epic is a car. The timing tower ranks them by progress. Pace compares progress to the plan line, which is the ghost car on the circuit. Tyre wear is friction: blockers and how long they've waited, reopened work, scope added after the start. Engine temp is work-in-progress pressure, and it's team-level only. Pit Wall never ranks people."

**5. Radio and garage (1:55–2:25)**: point at the ⛓ OPS chip on Mobile checkout, click the row, garage opens on the Teamwork Graph line.
> "The radio picks out what changed. [PIT-49] is boxed red: pace well under plan. And Pit Wall looks beyond this project: Teamwork Graph shows it's blocked by OPS-1, another team's open work, so the radio says talk to them early. Its garage shows what's wearing it down, and the next steps."

**6. Strategy (2:25–3:05)**: Strategy call → Find a way to make the date.
> "So what do we do? A what-if: box an epic or change capacity, and the forecast reruns. Or let Pit Wall search: 'Find a way to make the date'. The cheapest call is to box [the epic it picks]: on-time goes from [58] to [new] percent."

**7. Act (3:05–3:35)**: garage → Box this epic → preview → confirm → toast → Undo.
> "And I can act on it here. Box this epic: a preview of exactly which items move to the next sprint, a confirm, done. Changed my mind? Undo puts them back."

**8. Replay (3:35–3:55)**: Replay 12 days, radio calls arriving on their days.
> "Replay shows the last two weeks, day by day, with each alert on the day it fired. It's rebuilt from Jira history, so it works on the first day you install."

**9. Race Engineer in Rovo (3:55–4:25)**: *demo site, EMPTY project, demo race on.* Chat (top bar) → Race Engineer → "Are we going to make the release date?", then "Find a way to make the date".
> "The same engine is a Rovo agent. Here it's on a demo race: ask the Race Engineer if we'll make it, and it calls Pit Wall's actions and answers with the same numbers you see on the wall. Its write actions always preview first and only act when you confirm."

**10. Close (4:25–4:45)**: demo site, a second empty project (or EMPTY after Exit demo) → Load demo race → wall appears.
> "On a brand-new project, one click loads a demo race, so anyone can try it. Pit Wall runs entirely on Atlassian: Forge, Forge storage and Forge LLMs, with nothing leaving the platform. It takes the context your organisation already has in Jira and turns it into one decision, so you can ship with confidence. Every release is a race. Now you've got a pit wall."

## If time is short (cut in this order)
1. Shot 8 (replay) down to 10 seconds
2. Shot 2 merged into shot 1
3. Shot 9 (Rovo) if it isn't available on the site

## After recording
- [ ] Under 5:00, audio levels checked, no personal tabs or emails visible
- [ ] Upload to YouTube as **public**, title "Pit Wall: race strategy for Jira releases (Codegeist 2026)"
- [ ] Link in the Devpost form and in the README
