import { expect, test } from 'bun:test';

import type { AgentCard, SentCard } from '@visor/editor/host';
import type { Ticket } from '@visor/shared/types';

import { agentLabel, takesReply } from './comment-threads';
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

// The iPhone app's tests read the same file, for its ordering, labels and replies.
for (const { name, cards, threads, labels, replyable } of fixtures)
  test(`hands the app ${name}`, () => {
    const built = cardsOf(cards);

    expect(phoneThreads(built)).toEqual(threads as ReturnType<typeof phoneThreads>);

    // The owner's labels are `snippetLocation`'s, which its own tests cover.
    const named = new Map(Object.entries(labels));

    for (const { comment } of built.agent)
      expect(agentLabel(comment)).toBe(named.get(comment.id) ?? '');

    expect([
      ...built.sent
        .filter(({ comment, thread }) => takesReply('owner', thread, Boolean(comment.sentKey)))
        .map(({ comment }) => comment.id),
      ...built.agent
        .filter(({ thread }) => takesReply('agent', thread, true))
        .map(({ comment }) => comment.id),
    ]).toEqual(replyable);
  });
