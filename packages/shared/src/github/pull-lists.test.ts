import { describe, expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { GithubPullSchema, GithubRunDetailSchema } from './github';
import { GITHUB_LIST_FILTERS, narrowList } from './pull-lists';
import fixtures from './pull-lists.fixtures.json';

const pulls = z.array(GithubPullSchema).parse(fixtures.pulls);
const runs = z.array(GithubRunDetailSchema.shape.run).parse(fixtures.runs);
const lists = z.array(z.enum(['authored', 'history', 'review', 'runs']));

describe('narrowList', () => {
  test.each(fixtures.cases)('$name', (item) => {
    const chosen = lists.parse(item.lists);

    const narrowed =
      item.items === 'runs'
        ? narrowList(runs, GITHUB_LIST_FILTERS.runs, item.choice)
        : narrowList(
            pulls,
            chosen.flatMap((list) => (list === 'runs' ? [] : GITHUB_LIST_FILTERS[list])),
            item.choice,
          );

    expect<number[]>(
      narrowed.shown.map((shown) => ('number' in shown ? shown.number : shown.id)),
    ).toEqual(item.shown);

    expect<Record<string, number | undefined>>(narrowed.counts).toEqual(item.counts);
    expect(narrowed.total).toBe(item.total);
    expect(narrowed.repositories).toEqual(item.repositories);
    expect(narrowed.workflows).toEqual(item.workflows);
    expect(narrowed.labels).toEqual(item.labels);
  });
});
