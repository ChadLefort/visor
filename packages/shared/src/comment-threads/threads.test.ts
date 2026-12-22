import { expect, test } from 'bun:test';

import type { AgentComment } from '../chats/ticket';
import { generalTicket } from '../home/dashboard.fixture';
import { withoutSent, withSent } from './sent-comments';
import {
  agentRoot,
  applyCommentChange,
  directoryComments,
  replyComment,
  resolvedStatus,
  sentStatus,
  takesReply,
} from './threads';

const AGENT: AgentComment = {
  id: 'c-1',
  path: 'src/a.ts',
  line: 2,
  endLine: 4,
  text: 'Look here',
  at: '2026-01-01T00:00:00.000Z',
};

const here = { ...generalTicket, key: 'PROJ-1', workspace: '/repo', agentComments: [AGENT] };

const COMMENT = { id: 'mine', path: 'src/a.ts', line: 1, text: 'code\n', note: 'Why?' };

test('sending keeps the comments that say something, and dismissing one takes its replies too', () => {
  const to = { key: 'PROJ-1', summary: 'Fix it' };
  const reply = { ...COMMENT, id: 'reply', replyTo: { id: 'mine', text: 'Why?' } };
  const sent = withSent([], [COMMENT, { ...COMMENT, id: 'yank', note: undefined }, reply], to);

  expect(sent).toMatchObject([
    { id: 'mine', text: 'code', sentTo: 'Fix it', sentKey: 'PROJ-1' },
    { id: 'reply' },
  ]);
  expect(withoutSent(sent, 'mine')).toEqual([]);
  expect(withoutSent(sent, 'reply').map(({ id }) => id)).toEqual(['mine']);
});

test('a thread says where it went or how it ended, and who can answer it', () => {
  const sent = withSent([], [COMMENT], { key: 'PROJ-1', summary: 'Fix it' });
  const [open] = directoryComments([here], '/repo', sent).sent;

  if (!open) throw new Error('The comment is gone.');

  expect(sentStatus(open)).toBe('Sent to Fix it');
  expect(takesReply('owner', open.thread, true)).toBe(false);
  expect(takesReply('agent', open.thread, true)).toBe(true);
  expect(takesReply('agent', open.thread, false)).toBe(false);

  const answered = {
    ...here,
    commentReplies: [{ id: 'r', to: 'mine', text: 'Because.', at: AGENT.at }],
  };

  const [talking] = directoryComments([answered], '/repo', sent).sent;

  expect(talking && takesReply('owner', talking.thread, true)).toBe(true);

  const done = { ...answered, resolvedComments: [{ id: 'mine', reason: 'Renamed', at: AGENT.at }] };
  const [closed] = directoryComments([done], '/repo', sent).sent;

  expect(closed && sentStatus(closed)).toBe('Resolved: Renamed');
  expect(closed && takesReply('owner', closed.thread, true)).toBe(false);
});

test('a change reaches only the conversation it is for', () => {
  const change = { key: 'PROJ-1', id: 'c-1', at: AGENT.at };
  const resolved = applyCommentChange(here, { ...change, action: 'resolve' });
  const [card] = directoryComments([resolved], '/repo', []).agent;

  expect(card && resolvedStatus(card.thread)).toBe('Resolved');
  expect(applyCommentChange(here, { ...change, action: 'dismiss' }).agentComments).toEqual([]);
  expect(applyCommentChange(here, { ...change, key: 'PROJ-2', action: 'dismiss' })).toBe(here);
});

test('a reply sits on the last line of what it answers, and quotes it in one short line', () => {
  const root = agentRoot({ ...AGENT, text: `Look\n${'here '.repeat(30)}` });
  const { line, note, replyTo } = replyComment(root, ' Done. ');

  expect({ line, note, id: replyTo.id }).toEqual({ line: 4, note: 'Done.', id: 'c-1' });
  expect(replyTo.text).toStartWith('Look here');
  expect(replyTo.text).toEndWith('…');
  expect(replyTo.text).toHaveLength(80);
});
