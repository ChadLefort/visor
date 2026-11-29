import { expect, it } from 'bun:test';

import type { Message } from '@visor/shared/types';

import { followReplies } from './useLiveReplies';
import type { LiveReplies } from './useLiveReplies';

const ask: Message = { id: 'ask', role: 'user', text: 'Is the cake real?' };
const answer: Message = { id: 'answer', role: 'assistant', text: 'The cake is a lie.' };
const older: Message = { id: 'older', role: 'assistant', text: 'An earlier reply.' };
const call: Message = { id: 'call', role: 'tool', text: '', toolName: 'read', toolPhase: 'call' };

const opened = (activity: Message[], partial = ''): LiveReplies => ({
  first: activity[0]?.id,
  known: new Set(activity.filter((message) => message.role === 'assistant').map(({ id }) => id)),
  stored: new Map(),
  ...(partial ? { partial: { key: 'reply-0', fresh: false } } : {}),
  count: 1,
});

it('leaves replies that were there when the page opened alone', () => {
  const replies = opened([ask, answer]);

  expect(followReplies(replies, [ask, answer], '')).toBe(replies);
});

it('hands the streaming reply its key when it lands, so its reveal carries on', () => {
  let replies = followReplies(opened([ask]), [ask], 'The cake');
  const streaming = replies.partial;

  expect(streaming).toEqual({ key: 'reply-1', fresh: true });

  replies = followReplies(replies, [ask, answer, call], '');

  expect(replies.partial).toBeUndefined();
  expect(replies.stored.get('answer')).toBe(streaming);
  expect(replies.stored.has('call')).toBe(false);
});

it('keeps a reply streaming before the page opened whole, through its hand-over too', () => {
  let replies = opened([ask], 'The cake');

  replies = followReplies(replies, [ask, answer], '');

  expect(replies.stored.get('answer')).toEqual({ key: 'reply-0', fresh: false });
});

it('reveals a reply that lands whole with nothing streamed before it', () => {
  const replies = followReplies(opened([ask]), [ask, answer], '');

  expect(replies.stored.get('answer')).toEqual({ key: 'reply-1', fresh: true });
});

it('gives the next stream a key of its own once one has landed in the same update', () => {
  let replies = followReplies(opened([ask]), [ask], 'First');

  replies = followReplies(replies, [ask, answer, call], 'Second');

  expect(replies.stored.get('answer')?.key).toBe('reply-1');
  expect(replies.partial).toEqual({ key: 'reply-2', fresh: true });
});

it('never reveals older replies loaded above the ones the page opened with', () => {
  const replies = opened([ask, answer]);

  expect(followReplies(replies, [older, ask, answer], '')).toBe(replies);
});
