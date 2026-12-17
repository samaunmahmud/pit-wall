/**
 * How far a paged Jira search goes before it stops. A Forge function has 25
 * seconds, and a big project's work items (with changelogs) can take longer than
 * that, so the search stops at a size or time budget and says it was cut.
 * Pure, so the limits are tested without Jira.
 */

/** Most work items one race load reads (20 pages of 100). */
export const MAX_WORK_ITEMS = 2000;

/** Time a work-item search may spend paging, leaving room for the rest of the load. */
export const WORK_ITEMS_BUDGET_MS = 12_000;

export interface PagingLimit {
  maxItems: number;
  budgetMs: number;
}

export const WORK_ITEMS_LIMIT: PagingLimit = { maxItems: MAX_WORK_ITEMS, budgetMs: WORK_ITEMS_BUDGET_MS };

/** True when the search should stop before asking for another page. */
export function pagingExhausted(loaded: number, elapsedMs: number, limit: PagingLimit): boolean {
  return loaded >= limit.maxItems || elapsedMs >= limit.budgetMs;
}
