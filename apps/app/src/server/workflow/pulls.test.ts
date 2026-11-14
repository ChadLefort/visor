import { expect, it } from 'bun:test';

import type { StoredItem } from './documents';
import { addPull, pullRequestsOf, removePull, switchPull } from './pulls';

const pull = (repo: string, number: number) => ({
  number,
  url: `https://github.com/example/${repo}/pull/${number}`,
});

type Pulls = Pick<StoredItem, 'pullRequest' | 'linkedPulls' | 'results'>;

const part = (pullRequest: ReturnType<typeof pull>) =>
  ({
    stage: 'babysit',
    outcome: 'returned',
    summary: '',
    recordedAt: '',
    part: { branch: 'b', pullRequest },
  }) as const;

it('lists stacked parts, then the ones linked besides, then the current one, each once', () => {
  const item: Pulls = {
    results: [part(pull('site', 1)), part(pull('site', 2))],
    linkedPulls: [pull('functions', 7), pull('site', 2)],
    pullRequest: pull('site', 3),
  };

  expect(pullRequestsOf(item).map((known) => known.url)).toEqual([
    pull('site', 1).url,
    pull('site', 2).url,
    pull('functions', 7).url,
    pull('site', 3).url,
  ]);
  expect(pullRequestsOf({ results: [] })).toEqual([]);
});

it('the agent moving to a new pull request keeps the one it was on listed', () => {
  const item: Pulls = { results: [], pullRequest: pull('site', 1) };

  switchPull(item, pull('site', 2));
  switchPull(item, pull('site', 2));

  expect(item.pullRequest).toEqual(pull('site', 2));
  expect(item.linkedPulls).toEqual([pull('site', 1)]);

  // Back to one already linked: it's current again and no longer listed twice.
  switchPull(item, pull('site', 1));
  expect(item.pullRequest).toEqual(pull('site', 1));
  expect(item.linkedPulls).toEqual([pull('site', 2)]);
});

it('the owner linking one never takes over the current one, unless there is none', () => {
  const empty: Pulls = { results: [] };

  addPull(empty, pull('site', 1));
  expect(empty.pullRequest).toEqual(pull('site', 1));

  addPull(empty, pull('functions', 4));
  addPull(empty, pull('functions', 4));
  expect(empty.pullRequest).toEqual(pull('site', 1));
  expect(empty.linkedPulls).toEqual([pull('functions', 4)]);
});

it('removing the current one makes the last linked current, and a finished part stays', () => {
  const item: Pulls = {
    results: [part(pull('site', 1))],
    linkedPulls: [pull('functions', 4)],
    pullRequest: pull('site', 2),
  };

  removePull(item, pull('site', 2).url);
  expect(item.pullRequest).toEqual(pull('functions', 4));
  expect(item.linkedPulls).toBeUndefined();

  removePull(item, pull('site', 1).url);
  expect(pullRequestsOf(item).map((known) => known.number)).toEqual([1, 4]);

  removePull(item, pull('functions', 4).url);
  expect(item.pullRequest).toBeUndefined();
});
