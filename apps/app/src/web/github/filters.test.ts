import { describe, expect, test } from 'bun:test';

import { type GithubPull, uniquePulls } from '@visor/shared/github';

import { countFilters } from '@/web/shared/filters/filters';

import { AUTHORED_FILTERS, GithubSearchSchema, HISTORY_FILTERS, REVIEW_FILTERS } from './filters';
import { githubSidebar } from './sidebar';

const pull = (fields: Partial<GithubPull>): GithubPull => ({
  repository: 'example/storefront',
  number: 1,
  title: 'A change',
  url: 'https://github.com/example/storefront/pull/1',
  author: 'chell',
  draft: false,
  state: 'open',
  branch: 'change',
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-10-25T12:00:00.000Z',
  stage: 'approved',
  statusLabel: 'Approved',
  ...fields,
});

const PULLS = [
  pull({}),
  pull({ checks: 'failed', review: 'required' }),
  pull({ mergeable: 'conflicting' }),
  pull({ checks: 'running' }),
  pull({ review: 'required' }),
  pull({ draft: true, checks: 'failed' }),
];

const counts = (defs: typeof AUTHORED_FILTERS, pulls = PULLS) =>
  Object.fromEntries(countFilters(defs, pulls).map(({ id, count }) => [id, count]));

describe('GitHub sidebar', () => {
  test('deduplicates authored/review requests and retains a cached current PR outside those lists', () => {
    const authored = pull({});
    const reviewing = pull({ repository: 'example/api', title: 'Review API' });
    const current = pull({ number: 9, state: 'merged', title: 'Current merged PR' });
    const data = { login: 'chell', authored: [authored], reviewing: [authored, reviewing] };
    const all = githubSidebar(data, current, '', []);

    expect(all.total).toBe(3);
    expect(all.groups.flatMap((group) => group.pulls)).toHaveLength(3);
    expect(githubSidebar(data, current, '#9', []).groups[0]?.pulls).toEqual([current]);
    expect(githubSidebar(data, current, 'API', ['review']).groups[0]?.pulls).toEqual([reviewing]);
    expect(githubSidebar(data, current, '', ['repo:example/api']).groups[0]?.pulls).toEqual([
      reviewing,
    ]);
    expect(githubSidebar(data, current, '', ['missing']).chosen).toEqual([]);
  });

  test('choices of one kind widen the list, and lists, states and repositories narrow it', () => {
    const failing = pull({ checks: 'failed' });
    const ready = pull({ number: 2 });
    const elsewhere = pull({ number: 3, repository: 'example/api', checks: 'failed' });
    const data = { login: 'chell', authored: [failing, ready], reviewing: [elsewhere] };

    const shown = (chosen: string[]) =>
      githubSidebar(data, undefined, '', chosen)
        .groups.flatMap((group) => group.pulls)
        .map((item) => `${item.repository}#${item.number}`);

    expect(shown(['attention', 'ready'])).toEqual([
      'example/storefront#1',
      'example/storefront#2',
      'example/api#3',
    ]);
    expect(shown(['attention', 'repo:example/api'])).toEqual(['example/api#3']);
    expect(shown(['mine', 'attention'])).toEqual(['example/storefront#1']);
    expect(shown(['repo:example/storefront', 'repo:example/api'])).toHaveLength(3);
    expect(githubSidebar(data, undefined, '', ['attention', 'gone']).chosen).toEqual(['attention']);
  });

  test('leaves PRs to the Needs you rows that show them until a search or filter, but keeps the open one', () => {
    const failing = pull({ checks: 'failed' });
    const ready = pull({ number: 2 });
    const asked = pull({ number: 3, repository: 'example/api' });
    const data = { login: 'chell', authored: [failing, ready], reviewing: [asked] };
    const covered = new Set(['example/storefront#1', 'example/api#3']);

    const shown = (query: string, chosen: string[], viewing?: string) =>
      githubSidebar(data, undefined, query, chosen, covered, viewing)
        .groups.flatMap((group) => group.pulls)
        .map((item) => item.number);

    expect(shown('', [])).toEqual([2]);
    expect(shown('', [], 'example/api#3')).toEqual([2, 3]);
    expect(shown('#', [])).toEqual([1, 2, 3]);
    expect(shown('', ['attention'])).toEqual([1]);
    // The menu still counts every PR, so a filter can bring the covered ones back.
    expect(githubSidebar(data, undefined, '', [], covered).total).toBe(3);
  });

  test('counts after text search and handles loading, empty and unmatched lists without new reads', () => {
    const data = {
      login: 'chell',
      authored: [pull({ checks: 'failed' })],
      reviewing: [pull({ number: 2, draft: true })],
    };

    const result = githubSidebar(data, undefined, '#1', ['attention']);

    expect(result.total).toBe(1);
    expect(result.options.find((option) => option.id === 'attention')?.count).toBe(1);
    expect(result.groups[0]?.pulls).toHaveLength(1);
    expect(githubSidebar(data, undefined, 'nothing matches', []).groups).toEqual([]);
    expect(githubSidebar(undefined, undefined, '', []).groups).toEqual([]);
  });
});

describe('GitHub filters', () => {
  test('All PRs combines the lists once per repository and number', () => {
    const older = pull({ updatedAt: '2026-10-24T12:00:00Z' });
    const newer = pull({ number: 2 });
    const elsewhere = pull({ repository: 'example/api' });

    expect(uniquePulls([older, newer, older, elsewhere])).toEqual([newer, elsewhere, older]);
    expect(uniquePulls([])).toEqual([]);
  });

  test("puts each of the owner's pull requests in exactly one group", () => {
    expect(counts(AUTHORED_FILTERS)).toEqual({ attention: 2, waiting: 2, ready: 1, draft: 1 });

    for (const item of PULLS)
      expect(AUTHORED_FILTERS.filter((def) => def.test(item))).toHaveLength(1);
  });

  test.each(['merged', 'closed'] as const)(
    '%s is history, never open work or a review request',
    (state) => {
      for (const item of PULLS.map((item) => ({ ...item, state }))) {
        expect(AUTHORED_FILTERS.some((def) => def.test(item))).toBe(false);
        expect(REVIEW_FILTERS.some((def) => def.test(item))).toBe(false);
        expect(HISTORY_FILTERS.filter((def) => def.test(item)).map((def) => def.id)).toEqual([
          state,
        ]);
      }
    },
  );

  test('the address holds several states, repositories and labels, dropping bad ones', () => {
    expect(
      GithubSearchSchema.parse({
        show: ['attention', 'merged', 'Not a state'],
        repo: ['example/site', 'not a repository'],
        label: ['bug', 'needs review'],
        workflow: 'CI',
      }),
    ).toEqual({
      show: ['attention', 'merged'],
      repo: 'example/site',
      label: ['bug', 'needs review'],
      workflow: 'CI',
    });
  });

  test('review requests are ready unless checks fail or they conflict', () => {
    expect(
      counts(
        REVIEW_FILTERS,
        PULLS.filter((item) => !item.draft),
      ),
    ).toEqual({
      ready: 3,
      attention: 2,
    });
  });
});
