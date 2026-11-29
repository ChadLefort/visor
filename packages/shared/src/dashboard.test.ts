import { expect, it } from 'bun:test';

import { linkedPullUrls, ticketPulls } from './dashboard';
import type { Dashboard } from './dashboard';

const pull = (number: number) => ({
  number,
  url: `https://github.com/example/site/pull/${number}`,
});

it('lists a ticket’s pull requests, or just its current one when that’s all it has', () => {
  const current = pull(3);

  expect(ticketPulls({ pullRequest: current })).toEqual([current]);
  expect(ticketPulls({})).toEqual([]);
  expect(ticketPulls({ pullRequest: current, pullRequests: [pull(1), current] })).toHaveLength(2);
});

it('links the pull requests a ticket or chat points at, and the ones its stacked parts finished', () => {
  const dashboard = {
    tickets: [{ results: [{ part: { pullRequest: pull(1) } }, {}], pullRequest: pull(2) }],
    chats: [{ results: [], pullRequests: [pull(3)] }, { results: [] }],
  } as unknown as Dashboard;

  expect([...linkedPullUrls(dashboard)].toSorted()).toEqual([
    pull(1).url,
    pull(2).url,
    pull(3).url,
  ]);
});
