import { expect, it } from 'bun:test';

import type { Ticket } from '../chats/ticket';
import type { Dashboard } from '../home/dashboard';
import { needsRevision } from './needs-you-rows';

const at = '2036-03-03T09:30:00.000Z';
const now = Date.parse(at);

const ticket = (key: string, status: Ticket['status']) =>
  ({ key, kind: 'chat', status, summary: key, updatedAt: at }) as Ticket;

const dashboard = (tickets: Ticket[]) => ({ tickets, jira: {} }) as unknown as Dashboard;

const waiting = [ticket('chat-a', 'approval'), ticket('chat-b', 'running')];
const before = needsRevision(dashboard(waiting), [], now);

it('stays put while a reply streams', () => {
  const streamed = waiting.map((item) => ({ ...item, updatedAt: '2036-03-03T09:31:00.000Z' }));

  expect(needsRevision(dashboard(streamed), [], now)).toBe(before);
});

it('moves when a conversation starts or stops waiting on the owner, here or linked', () => {
  const asking = [waiting[0], { ...ticket('chat-b', 'waiting'), question: 'Ship it?' }];

  const linked = [
    { instance: { url: 'https://studio.invalid', name: 'Studio' }, items: [asking[1]] },
  ];

  expect(needsRevision(dashboard(asking), [], now)).not.toBe(before);
  expect(needsRevision(dashboard(waiting.slice(1)), [], now)).not.toBe(before);
  expect(needsRevision(dashboard(waiting), linked as never, now)).not.toBe(before);
});
