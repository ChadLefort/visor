/** @vitest-environment happy-dom */
import { expect, setSystemTime, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { markSent } from '@visor/editor/comments/snippets';
import type { AgentComment, Ticket } from '@visor/shared/chats/ticket';
import type { CodeComment } from '@visor/shared/code/comments';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { createElement } from 'react';
import type { ReactNode } from 'react';

import { DASHBOARD_KEY } from '~/web/data/query-keys';

import { useDirectoryComments } from './comment-threads';

const DIRECTORY = '/repo';

const codeComment = (id: string, extra: Partial<CodeComment> = {}): CodeComment => ({
  id,
  path: 'src/a.ts',
  line: 1,
  text: 'code',
  note: `Note ${id}`,
  ...extra,
});

const send = (to: string, at: string, ...comments: CodeComment[]) => {
  setSystemTime(new Date(at));

  try {
    markSent(DIRECTORY, comments, { key: to, summary: 'Fix it' });
  } finally {
    setSystemTime();
  }
};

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

const directoryComments = (tickets: Ticket[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  client.setQueryData(DASHBOARD_KEY, { ...dashboard, tickets });

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);

  return renderHook(() => useDirectoryComments(DIRECTORY), { wrapper }).result.current;
};

test('a thread runs in the order it was said, whoever said it', () => {
  const here = ticket('PROJ-1', DIRECTORY, {
    agentComments: [AGENT],
    commentReplies: [
      { id: 'r1', to: 'c-1', text: 'First', at: '2026-01-01T00:00:00.000Z' },
      { id: 'r3', to: 'c-1', text: 'Third', at: '2026-01-01T00:00:02.000Z' },
      { id: 'r9', to: 'another', text: 'Not here', at: '2026-01-01T00:00:01.000Z' },
    ],
  });

  send(
    'PROJ-1',
    '2026-01-01T00:00:01.000Z',
    codeComment('r2', { replyTo: { id: 'c-1', text: 'Look here' } }),
    codeComment('not-a-reply'),
  );

  const [card] = directoryComments([here]).agent;

  expect(card?.thread.replies.map(({ id, by }) => [id, by])).toEqual([
    ['r1', 'agent'],
    ['r2', 'owner'],
    ['r3', 'agent'],
  ]);
});

test('a sent comment is resolved only by the conversation it went to', () => {
  const resolved = (key: string, id: string) =>
    ticket(key, DIRECTORY, { resolvedComments: [{ id, at: '2026-01-01T00:00:00.000Z' }] });

  send('PROJ-1', '2026-01-01T00:00:01.000Z', codeComment('a'), codeComment('b'));
  send('PROJ-3', '2026-01-01T00:00:01.000Z', codeComment('gone'));

  const { sent: cards } = directoryComments([resolved('PROJ-1', 'a'), resolved('PROJ-2', 'b')]);

  expect(cards.map(({ comment, thread }) => [comment.id, Boolean(thread.resolved)])).toEqual([
    ['a', true],
    ['b', false],
    ['gone', false],
  ]);
});

test('the agent’s comments come from conversations in this directory, and replies stay in threads', () => {
  const here = ticket('PROJ-1', DIRECTORY, { agentComments: [AGENT] });
  const elsewhere = ticket('PROJ-2', '/other', { agentComments: [{ ...AGENT, id: 'c-2' }] });

  send(
    'PROJ-1',
    '2026-01-01T00:00:01.000Z',
    codeComment('r', { replyTo: { id: 'c-1', text: 'Look here' } }),
  );

  const { agent, sent: cards } = directoryComments([here, elsewhere]);

  expect(agent.map(({ comment }) => comment.id)).toEqual(['c-1']);
  expect(agent[0]?.conversation.key).toBe('PROJ-1');
  expect(agent[0]?.thread.replies.map(({ id }) => id)).toEqual(['r']);
  expect(cards).toEqual([]);
});
