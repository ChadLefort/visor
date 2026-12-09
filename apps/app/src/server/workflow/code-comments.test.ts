import { expect, test } from 'bun:test';

import { commentIdLine } from '@visor/shared/code/comment-ids';

import {
  addAgentComment,
  addCommentReply,
  changeAgentComment,
  noteSentComments,
  parseCommentChange,
  resolveComment,
} from './code-comments';
import type { StoredItem } from './documents';

const AT = '2026-01-01T00:00:00.000Z';

// oxlint-disable-next-line visor/comments -- limit set by the published docs
// The limit the code review docs promise.
const AGENT_COMMENTS = 30;

const item = () => ({}) as StoredItem;

const comment = (id: string) => ({ id, path: 'a.ts', line: 1, endLine: 1, text: 'Hm', at: AT });

const sent = (...ids: string[]) => {
  const stored = item();

  noteSentComments(stored, ids.map((id) => `### 1. \`a.ts\`\n${commentIdLine(id)}`).join('\n\n'));

  return stored;
};

test('only a comment sent to this conversation, or left in it, can be resolved', () => {
  const stored = sent('one');

  expect(() => resolveComment(stored, 'other', undefined, AT)).toThrow('no comment other');
  expect(resolveComment(stored, 'one', 'done', AT)).toBe('resolved');

  addAgentComment(stored, comment('mine'));
  expect(resolveComment(stored, 'mine', undefined, AT)).toBe('resolved');
  expect(stored.resolvedComments?.map(({ id }) => id)).toEqual(['one', 'mine']);
});

test('resolving the same id again stays one entry, keeping a reason unless there’s a new one', () => {
  const stored = sent('one');

  resolveComment(stored, 'one', 'first', AT);
  expect(resolveComment(stored, 'one', undefined, AT)).toBe('already');
  expect(stored.resolvedComments).toEqual([{ id: 'one', reason: 'first', at: AT }]);

  resolveComment(stored, 'one', 'second', AT);
  expect(stored.resolvedComments).toEqual([{ id: 'one', reason: 'second', at: AT }]);
});

test('a looping agent stops at the limit, and running a call again adds nothing', () => {
  const stored = item();

  for (let index = 0; index < AGENT_COMMENTS; index += 1) {
    addAgentComment(stored, comment(`c${index}`));
  }

  addAgentComment(stored, comment('c0'));
  expect(stored.agentComments).toHaveLength(AGENT_COMMENTS);
  expect(() => addAgentComment(stored, comment('more'))).toThrow('the limit');
});

test('a reply needs a comment to go on, and running a call again adds nothing', () => {
  const stored = sent('one');
  const reply = { id: 'r1', to: 'one', text: 'Because.', at: AT };

  expect(() => addCommentReply(stored, { ...reply, to: 'other' })).toThrow('no comment other');

  addCommentReply(stored, reply);
  addCommentReply(stored, reply);
  expect(stored.commentReplies).toEqual([reply]);
});

test('the owner resolves or dismisses only the agent’s, and dismissing makes room', () => {
  const stored = sent('owners');

  addAgentComment(stored, comment('mine'));
  addCommentReply(stored, { id: 'r1', to: 'mine', text: 'Also.', at: AT });

  expect(() => changeAgentComment(stored, { action: 'dismiss', id: 'owners' }, AT)).toThrow('gone');

  changeAgentComment(stored, { action: 'resolve', id: 'mine' }, AT);
  expect(stored.resolvedComments).toEqual([{ id: 'mine', at: AT }]);

  changeAgentComment(stored, { action: 'dismiss', id: 'mine' }, AT);
  expect(stored.resolvedComments).toEqual([]);
  expect(stored.agentComments).toEqual([]);
  expect(stored.commentReplies).toEqual([]);
});

test('what the page asks for is checked', () => {
  expect(parseCommentChange({ action: 'resolve', id: 'a' })).toEqual({
    action: 'resolve',
    id: 'a',
  });
  expect(() => parseCommentChange({ action: 'delete', id: 'a' })).toThrow('Resolve or dismiss');
  expect(() => parseCommentChange({ action: 'resolve', id: 7 })).toThrow('Resolve or dismiss');
  expect(() => parseCommentChange({ action: 'resolve', id: 'x'.repeat(65) })).toThrow(
    'Resolve or dismiss',
  );
});
