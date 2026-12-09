import { expect, test } from 'bun:test';

import type { SentComment } from '@visor/editor/comments/snippets';
import type { CommentThread } from '@visor/editor/host';
import type { AgentComment, Ticket } from '@visor/shared/chats/ticket';

import { reviewFiles } from './open-threads';

const sent = (id: string, extra: Partial<SentComment> = {}): SentComment => ({
  id,
  path: 'src/a.ts',
  line: 4,
  text: 'one',
  note: `Note ${id}`,
  sentTo: 'Fix it',
  sentKey: 'PROJ-1',
  sentAt: '2026-01-01T00:00:01.000Z',
  ...extra,
});

const AGENT: AgentComment = {
  id: 'c-1',
  path: 'src/b.ts',
  line: 2,
  endLine: 3,
  text: 'Look here',
  at: '2026-01-01T00:00:05.000Z',
};

const OPEN: CommentThread = { replies: [] };

const RESOLVED: CommentThread = {
  resolved: { id: 'done', at: '2026-01-01T00:00:00.000Z' },
  replies: [],
};

test('one chip per file with open threads, newest activity first, going to the newest thread', () => {
  const here = { key: 'PROJ-1', workspace: '/repo' } as Ticket;

  const comments = {
    sent: [
      { comment: sent('first'), thread: OPEN },
      { comment: sent('second', { line: 9, sentAt: '2026-01-01T00:00:03.000Z' }), thread: OPEN },
      { comment: sent('done', { path: 'src/d.ts' }), thread: RESOLVED },
      { comment: sent('theirs', { sentKey: 'PROJ-2', path: 'src/e.ts' }), thread: OPEN },
    ],
    agent: [
      { comment: AGENT, conversation: here, thread: OPEN },
      {
        comment: { ...AGENT, id: 'c-done', path: 'src/c.ts' },
        conversation: here,
        thread: RESOLVED,
      },
    ],
  };

  expect(reviewFiles('PROJ-1', comments)).toEqual([
    { file: 'src/b.ts', line: 2, threads: 1, at: '2026-01-01T00:00:05.000Z' },
    { file: 'src/a.ts', line: 9, threads: 2, at: '2026-01-01T00:00:03.000Z' },
  ]);
  expect(reviewFiles('PROJ-2', comments).map(({ file }) => file)).toEqual(['src/e.ts']);
});
