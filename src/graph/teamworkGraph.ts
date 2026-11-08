import api from '@forge/api';

/**
 * Teamwork Graph access.
 *
 * Constraints (verified Nov 2026, re-check the docs before relying on them):
 *  - Preview API, only for apps installed in Jira or Confluence.
 *  - Only documented backend path is api.asUser().requestTeamworkGraph(...).
 *    It cannot run as the app, so DO NOT call this from scheduled triggers.
 *    Call it from resolvers / Rovo actions, where a user context exists.
 *  - Queries are GraphQL wrapping Cypher; build and test them in the
 *    Teamwork Graph GraphiQL playground first.
 */

export async function graphEcho(message = 'pit wall radio check'): Promise<unknown> {
  const res = await api.asUser().requestTeamworkGraph(`
    query {
      echo(myString: "${message.replace(/"/g, '')}")
    }
  `);
  return res.json();
}

export interface CrossTeamDependency {
  fromKey: string;
  toKey: string;
  toProjectKey: string;
  relation: string;
}

/**
 * TODO(phase 2): traverse the graph for work this release depends on that is
 * owned by other teams/projects (the "track conditions" and "blue flag" signals).
 * Prototype the Cypher in the playground, then paste it here.
 */
export async function fetchCrossTeamDependencies(_projectKey: string): Promise<CrossTeamDependency[]> {
  return [];
}
