import type { Message } from '@visor/shared/types';
import { useState } from 'react';

export type LiveReply = { key: string; fresh: boolean };

export type LiveReplies = {
  first?: string;
  known: ReadonlySet<string>;
  stored: ReadonlyMap<string, LiveReply>;
  partial?: LiveReply;
  count: number;
};

const isReply = (message: Message) =>
  message.role === 'assistant' && !message.source && message.thinking === undefined;

const openReplies = (activity: readonly Message[], partial: string): LiveReplies => ({
  first: activity[0]?.id,
  known: new Set(activity.filter(isReply).map((message) => message.id)),
  stored: new Map(),
  // Streaming before the page opened, so what's there already shows whole.
  ...(partial ? { partial: { key: 'reply-0', fresh: false } } : {}),
  count: 1,
});

export const followReplies = (
  replies: LiveReplies,
  activity: readonly Message[],
  partial: string,
): LiveReplies => {
  const start = activity.findIndex((message) => message.id === replies.first);

  const arrived = activity.filter(
    (message, index) => index > start && isReply(message) && !replies.known.has(message.id),
  );

  const latest = arrived.at(-1);
  let { known, stored, partial: streaming, count } = replies;

  if (latest) {
    known = new Set([...known, ...arrived.map((message) => message.id)]);
    stored = new Map(stored).set(latest.id, streaming ?? { key: `reply-${count++}`, fresh: true });
    streaming = undefined;
  }

  if (!partial) streaming = undefined;
  else streaming ??= { key: `reply-${count++}`, fresh: true };

  if (!latest && streaming === replies.partial) return replies;

  return { ...replies, known, stored, partial: streaming, count };
};

export const useLiveReplies = (activity: readonly Message[], partial: string) => {
  const [replies, setReplies] = useState(() => openReplies(activity, partial));
  const next = followReplies(replies, activity, partial);

  if (next !== replies) setReplies(next);

  return next;
};
