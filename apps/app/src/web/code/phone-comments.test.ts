import { expect, test } from 'bun:test';

import type { AgentCard, SentCard } from '@visor/editor/host';
import type { Ticket } from '@visor/shared/types';

import { phoneThreads } from './phone-comments';
import fixtures from './phone-comments.fixtures.json';

const conversation: Ticket = {
  key: 'TEST-431',
  source: 'jira',
  kind: 'coding',
  summary: 'Add the greeting banner',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'running',
  stage: 'implement',
  stages: [{ id: 'implement', name: 'Implement' }],
  results: [],
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-20T08:00:00.000Z',
};

type Reply = { id: string; by: string; text: string; at: string };

const repliesOf = (replies: readonly Reply[]) =>
  replies.map((reply) => ({
    ...reply,
    by: reply.by === 'agent' ? ('agent' as const) : ('owner' as const),
  }));

const cardsOf = ({ sent, agent }: (typeof fixtures)[number]['cards']) => ({
  sent: sent.map(({ comment: { whole, ...comment }, thread }): SentCard => ({
    comment: { ...comment, ...(whole ? { whole } : {}) },
    thread: { replies: repliesOf(thread.replies) },
  })),
  agent: agent.map(({ comment, conversation: { key, summary }, thread }): AgentCard => ({
    comment,
    conversation: { ...conversation, key, summary },
    thread: {
      ...(thread.resolved ? { resolved: thread.resolved } : {}),
      replies: repliesOf(thread.replies),
    },
  })),
});

// The iPhone app decodes the same threads, and its tests order them.
for (const { name, cards, threads } of fixtures)
  test(`hands the app ${name}, labelled and saying which take a reply`, () => {
    expect(phoneThreads(cardsOf(cards))).toEqual(threads as ReturnType<typeof phoneThreads>);
  });
