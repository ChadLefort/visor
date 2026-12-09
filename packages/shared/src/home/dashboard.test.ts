import { expect, it } from 'bun:test';

import type { Ticket } from '../chats/ticket';
import { linkedPullUrls, linkedTicketKeys, linksOf, ticketPulls } from './dashboard';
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

it('links a Jira run to its own ticket and any conversation to the tickets it points at', () => {
  const dashboard = {
    tickets: [{ source: 'jira', key: 'TEST-1', results: [], linkedTicket: { key: 'TEST-2' } }],
    chats: [{ source: 'local', key: 'chat-1', results: [], linkedTickets: [{ key: 'TEST-2' }] }],
  } as unknown as Dashboard;

  expect(linkedTicketKeys(dashboard).toSorted()).toEqual(['TEST-1', 'TEST-2']);
});

it("keeps a Jira run's own ticket and its finished parts' pull requests from being unlinked", () => {
  const run = {
    source: 'jira',
    key: 'TEST-1',
    results: [{ part: { pullRequest: pull(1) } }],
    linkedTickets: [{ key: 'TEST-2' }],
    pullRequests: [pull(1), pull(2)],
  } as unknown as Ticket;

  expect(linksOf(run)).toEqual({
    tickets: [
      { id: 'TEST-1', fixed: true },
      { id: 'TEST-2', fixed: false },
    ],
    pulls: [
      { id: pull(1).url, fixed: true },
      { id: pull(1).url, fixed: false },
      { id: pull(2).url, fixed: false },
    ],
  });
});
