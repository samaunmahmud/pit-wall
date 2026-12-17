import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_WORK_ITEMS, pagingExhausted, WORK_ITEMS_LIMIT } from '../src/jira/paging';

// A fake @forge/api whose issue search serves numbered pages of 100, newest first.
const state = vi.hoisted(() => ({ total: 0, bodies: [] as Record<string, unknown>[] }));
const requestJira = vi.hoisted(() =>
  vi.fn(async (_path: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}') as { nextPageToken?: string; maxResults: number };
    state.bodies.push(body);
    const start = body.nextPageToken ? Number(body.nextPageToken) : 0;
    const end = Math.min(state.total, start + body.maxResults);
    // Newest first: issue N is created on day N, so the page runs from the highest number down.
    const issues = Array.from({ length: end - start }, (_, i) => {
      const n = state.total - start - i;
      return {
        key: `BIG-${n}`,
        fields: {
          summary: 's',
          status: { name: 'Done', statusCategory: { key: 'done' } },
          issuetype: { name: 'Story' },
          parent: { key: 'BIG-0' },
          created: new Date(Date.UTC(2024, 0, 1) + n * 3_600_000).toISOString(),
          resolutiondate: new Date(Date.UTC(2024, 0, 1) + n * 3_600_000 + 60_000).toISOString(),
          labels: [],
        },
        changelog: { histories: [] },
      };
    });
    const isLast = end >= state.total;
    return {
      ok: true,
      status: 200,
      json: async () => ({ issues, isLast, nextPageToken: isLast ? undefined : String(end) }),
      text: async () => '',
    };
  }),
);
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira }), asApp: () => ({ requestJira }) },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ''), ''),
}));

const { fetchWorkItems } = await import('../src/jira/client');

beforeEach(() => {
  state.bodies = [];
  requestJira.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('pagingExhausted', () => {
  it('stops at the item cap or the time budget, not before', () => {
    expect(pagingExhausted(MAX_WORK_ITEMS - 100, 0, WORK_ITEMS_LIMIT)).toBe(false);
    expect(pagingExhausted(MAX_WORK_ITEMS, 0, WORK_ITEMS_LIMIT)).toBe(true);
    expect(pagingExhausted(100, WORK_ITEMS_LIMIT.budgetMs - 1, WORK_ITEMS_LIMIT)).toBe(false);
    expect(pagingExhausted(100, WORK_ITEMS_LIMIT.budgetMs, WORK_ITEMS_LIMIT)).toBe(true);
  });
});

describe('fetchWorkItems on big projects', () => {
  it('reads a normal project whole, oldest first', async () => {
    state.total = 250;
    const { items, truncated } = await fetchWorkItems('BIG');
    expect(truncated).toBe(false);
    expect(items).toHaveLength(250);
    expect(items[0]!.key).toBe('BIG-1');
    expect(items.at(-1)!.key).toBe('BIG-250');
    expect(String((state.bodies[0] as { jql: string }).jql)).toContain('ORDER BY created DESC');
  });

  it('stops at the cap, keeping the newest items and dropping the oldest', async () => {
    state.total = 5000;
    const { items, truncated } = await fetchWorkItems('BIG');
    expect(truncated).toBe(true);
    expect(requestJira).toHaveBeenCalledTimes(MAX_WORK_ITEMS / 100);
    expect(items).toHaveLength(MAX_WORK_ITEMS);
    expect(items[0]!.key).toBe(`BIG-${5000 - MAX_WORK_ITEMS + 1}`);
    expect(items.at(-1)!.key).toBe('BIG-5000');
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('truncated=true'));
  });

  it('a project exactly at the cap is not called cut', async () => {
    state.total = MAX_WORK_ITEMS;
    expect((await fetchWorkItems('BIG')).truncated).toBe(false);
  });
});
