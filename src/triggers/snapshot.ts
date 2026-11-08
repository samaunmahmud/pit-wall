import { getRaceState } from '../raceService';
import { getTrackedProjects, saveSnapshot } from '../storage/snapshots';

/**
 * Daily scheduled trigger. Runs as the app (no user), so it uses Jira REST only —
 * never the Teamwork Graph API, which requires a user context.
 */
export async function snapshotTrigger(): Promise<void> {
  const projects = await getTrackedProjects();
  const date = new Date().toISOString().slice(0, 10);
  for (const projectKey of projects) {
    try {
      const state = await getRaceState(projectKey, 'app');
      await saveSnapshot({
        date,
        projectKey,
        cars: state.cars,
        remaining: state.cars.reduce((s, c) => s + (c.total - c.done), 0),
        doneThisWeek: 0,
      });
    } catch (err) {
      console.error(`Snapshot failed for ${projectKey}`, err);
    }
  }
}
