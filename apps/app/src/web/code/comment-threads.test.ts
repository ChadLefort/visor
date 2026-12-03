import { expect, test } from 'bun:test';

import type { SentComment } from '@visor/editor/comments/snippets';
import type { AgentComment, Ticket } from '@visor/shared/types';

import { directoryComments, threadOf } from './comment-threads';

const sent = (id: string, extra: Partial<SentComment> = {}): SentComment => ({
  id,
  path: 'src/a.ts',
  line: 1,
  text: 'code',
  note: `Note ${id}`,
  sentTo: 'Fix it',
  sentKey: 'PROJ-1',
  sentAt: '2026-01-01T00:00:01.000Z',
  ...extra,
});

const AGENT: AgentComment = {
  id: 'c-1',
  path: 'src/a.ts',
  line: 2,
  endLine: 2,
  text: 'Look here',
  at: '2026-01-01T00:00:00.000Z',
};

const ticket = (key: string, workspace: string, extra: Partial<Ticket> = {}) =>
  ({ key, workspace, ...extra }) as Ticket;

test('a thread runs in the order it was said, whoever said it', () => {
  const source = {
    commentReplies: [
      { id: 'r1', to: 'c-1', text: 'First', at: '2026-01-01T00:00:00.000Z' },
      { id: 'r3', to: 'c-1', text: 'Third', at: '2026-01-01T00:00:02.000Z' },
      { id: 'r9', to: 'another', text: 'Not here', at: '2026-01-01T00:00:01.000Z' },
    ],
  };

  const reply = sent('r2', { replyTo: { id: 'c-1', text: 'Look here' } });
  const { replies } = threadOf(source, 'c-1', [reply, sent('not-a-reply')]);

  expect(replies.map(({ id, by }) => [id, by])).toEqual([
    ['r1', 'agent'],
    ['r2', 'owner'],
    ['r3', 'agent'],
  ]);
});

test('a sent comment is resolved only by the conversation it went to', () => {
  const resolved = (key: string, id: string) =>
    ticket(key, '/repo', { resolvedComments: [{ id, at: '2026-01-01T00:00:00.000Z' }] });

  const { sent: cards } = directoryComments(
    [resolved('PROJ-1', 'a'), resolved('PROJ-2', 'b')],
    '/repo',
    [sent('a'), sent('b'), sent('old', { sentKey: undefined })],
  );

  expect(cards.map(({ comment, thread }) => [comment.id, Boolean(thread.resolved)])).toEqual([
    ['a', true],
    ['b', false],
    ['old', false],
  ]);
});

test('the agent’s comments come from conversations in this directory, and replies stay in threads', () => {
  const here = ticket('PROJ-1', '/repo', { agentComments: [AGENT] });
  const elsewhere = ticket('PROJ-2', '/other', { agentComments: [{ ...AGENT, id: 'c-2' }] });
  const reply = sent('r', { replyTo: { id: 'c-1', text: 'Look here' } });

  const { agent, sent: cards } = directoryComments([here, elsewhere], '/repo', [reply]);

  expect(agent.map(({ comment }) => comment.id)).toEqual(['c-1']);
  expect(agent[0]?.conversation.key).toBe('PROJ-1');
  expect(agent[0]?.thread.replies.map(({ id }) => id)).toEqual(['r']);
  expect(cards).toEqual([]);
});
