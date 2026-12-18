# Pit Wall privacy policy

Last updated: 17 December 2026

Pit Wall is a Jira app built on Atlassian Forge. This policy explains what it reads, what it stores, and where that data goes.

## Where your data goes

Nowhere outside Atlassian. Pit Wall runs entirely on Atlassian's Forge platform and is eligible for the Runs on Atlassian program:

- Code runs in Forge functions hosted by Atlassian.
- Stored data lives in Forge storage, hosted by Atlassian.
- The optional AI race report uses Forge LLMs, which are hosted by Atlassian.
- Pit Wall calls no external services, and no data leaves the Atlassian platform.

## What it reads

While you use the app, Pit Wall reads the Jira project you open: its epics and work items (status, dates, labels, parent epic, change history) and its boards and sprints. It also reads which work items each epic is blocked by or linked to, from Atlassian's Teamwork Graph and the epic's own issue links, with their key, project, status and parent epic. It reads all of this with your permissions, to calculate the race view. Assignee IDs are only used to count how much work is in progress across the team. They are never stored, displayed or ranked.

## What it stores

Pit Wall stores the following in Forge storage, per project:

- **Race settings:** the race start, the target date, the throughput window, the blocked-status rules and the sprint commitment.
- **Daily telemetry snapshots:** team-level figures for each epic, such as progress, pace, tyre wear, engine temperature and the number of items left. Each snapshot includes the epic's key and title.
- **Two app flags:** whether demo mode is on, and which projects are tracked for the daily snapshot.

Pit Wall builds no personal profiles and never stores scores or rankings for individual people.

Your browser also keeps one local flag that records whether you've seen the quick tour.

## Writes to Jira

Pit Wall changes your Jira only when you confirm an action, for example moving an epic's sprint work to the next sprint, adding a "blocked" label, or adding a comment. Each change shows a preview first.

## Tracking

Pit Wall has no analytics, no tracking, no cookies and no advertising.

## Deletion

When the app is uninstalled, Atlassian removes its stored data from Forge storage under the Forge platform's data retention rules.

## Contact

For questions or requests, contact the developer through GitHub: https://github.com/samaunmahmud
