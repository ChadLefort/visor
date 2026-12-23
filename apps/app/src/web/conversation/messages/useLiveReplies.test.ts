/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderHook } from '@testing-library/react';
import type { Message } from '@visor/shared/chats/transcript';

import { typingReply, useLiveReplies } from './useLiveReplies';

const ask: Message = { id: 'ask', role: 'user', text: 'Is the cake real?' };
const answer: Message = { id: 'answer', role: 'assistant', text: 'The cake is a lie.' };
const older: Message = { id: 'older', role: 'assistant', text: 'An earlier reply.' };
const call: Message = { id: 'call', role: 'tool', text: '', toolName: 'read', toolPhase: 'call' };

type Props = { activity: Message[]; partial: string };

const open = (activity: Message[], partial = '') =>
  renderHook(({ activity, partial }: Props) => useLiveReplies(activity, partial), {
    initialProps: { activity, partial },
  });

it('leaves replies that were there when the page opened alone', () => {
  const { result, rerender } = open([ask, answer]);
  const opened = result.current;

  rerender({ activity: [ask, answer], partial: '' });

  expect(result.current).toBe(opened);
});

it('hands the streaming reply its key when it lands, so its reveal carries on', () => {
  const { result, rerender } = open([ask]);

  rerender({ activity: [ask], partial: 'The cake' });

  const streaming = result.current.partial;

  expect(streaming).toEqual({ key: 'reply-1', fresh: true });

  rerender({ activity: [ask, answer, call], partial: '' });

  expect(result.current.partial).toBeUndefined();
  expect(result.current.stored.get('answer')).toBe(streaming);
  expect(result.current.stored.has('call')).toBe(false);
});

it('keeps a reply streaming before the page opened whole, through its hand-over too', () => {
  const { result, rerender } = open([ask], 'The cake');

  rerender({ activity: [ask, answer], partial: '' });

  expect(result.current.stored.get('answer')).toEqual({ key: 'reply-0', fresh: false });
});

it('reveals a reply that lands whole with nothing streamed before it', () => {
  const { result, rerender } = open([ask]);

  rerender({ activity: [ask, answer], partial: '' });

  expect(result.current.stored.get('answer')).toEqual({ key: 'reply-1', fresh: true });
});

it('gives the next stream a key of its own once one has landed in the same update', () => {
  const { result, rerender } = open([ask]);

  rerender({ activity: [ask], partial: 'First' });
  rerender({ activity: [ask, answer, call], partial: 'Second' });

  expect(result.current.stored.get('answer')?.key).toBe('reply-1');
  expect(result.current.partial).toEqual({ key: 'reply-2', fresh: true });
});

it('types only the newest reply, so an older one is done once the next starts', () => {
  const { result, rerender } = open([ask]);

  rerender({ activity: [ask, answer], partial: '' });
  expect(typingReply(result.current, 'answer')?.key).toBe('reply-1');

  rerender({ activity: [ask, answer], partial: 'Next' });
  expect(typingReply(result.current, 'answer')).toBeUndefined();

  const next: Message = { id: 'next', role: 'assistant', text: 'Next up.' };

  rerender({ activity: [ask, answer, next], partial: '' });
  expect(typingReply(result.current, 'answer')).toBeUndefined();
  expect(typingReply(result.current, 'next')?.key).toBe('reply-2');
});

it('never reveals older replies loaded above the ones the page opened with', () => {
  const { result, rerender } = open([ask, answer]);
  const opened = result.current;

  rerender({ activity: [older, ask, answer], partial: '' });

  expect(result.current).toBe(opened);
});
