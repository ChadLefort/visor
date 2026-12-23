import type { Message } from '@visor/shared/chats/transcript';
import { useState } from 'react';

export type LiveReply = { key: string; fresh: boolean };

type LiveReplies = {
  first?: string;
  known: ReadonlySet<string>;
  stored: ReadonlyMap<string, LiveReply>;
  partial?: LiveReply;
  newest?: string;
  count: number;
};

const isReply = (message: Message) =>
  message.role === 'assistant' && !message.source && message.thinking === undefined;

const openReplies = (activity: readonly Message[], partial: string): LiveReplies => ({
  first: activity[0]?.id,
  known: new Set(activity.filter(isReply).map((message) => message.id)),
  stored: new Map(),
  // Streaming before the page opened, so what's there already shows whole.
  ...(partial ? { partial: { key: 'reply-0', fresh: false }, newest: 'reply-0' } : {}),
  count: 1,
});

const followReplies = (
  replies: LiveReplies,
  activity: readonly Message[],
  partial: string,
): LiveReplies => {
  const start = activity.findIndex((message) => message.id === replies.first);

  const arrived = activity.filter(
    (message, index) => index > start && isReply(message) && !replies.known.has(message.id),
  );

  const latest = arrived.at(-1);
  let { known, stored, partial: streaming, newest, count } = replies;

  if (latest) {
    known = new Set([...known, ...arrived.map((message) => message.id)]);

    const reply = streaming ?? { key: `reply-${count++}`, fresh: true };

    stored = new Map(stored).set(latest.id, reply);
    newest = reply.key;
    streaming = undefined;
  }

  if (!partial) streaming = undefined;
  else streaming ??= { key: `reply-${count++}`, fresh: true };

  newest = streaming?.key ?? newest;

  if (!latest && streaming === replies.partial) return replies;

  return { ...replies, known, stored, partial: streaming, newest, count };
};

export const typingReply = ({ stored, newest }: LiveReplies, messageId: string) => {
  const reply = stored.get(messageId);

  return reply?.key === newest ? reply : undefined;
};

export const useLiveReplies = (activity: readonly Message[], partial: string) => {
  const [replies, setReplies] = useState(() => openReplies(activity, partial));
  const next = followReplies(replies, activity, partial);

  if (next !== replies) setReplies(next);

  return next;
};
