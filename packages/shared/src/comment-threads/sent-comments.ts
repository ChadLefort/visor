import * as z from 'zod/mini';

import { CodeCommentSchema } from '../code/comments';
import type { CodeComment } from '../code/comments';

export const SentCommentSchema = z.extend(CodeCommentSchema, {
  sentTo: z.string(),
  sentKey: z.optional(z.string()),
  sentAt: z.optional(z.string()),
});

export type SentComment = z.infer<typeof SentCommentSchema>;

const MAX_SENT = 50;

export type SentTo = { key: string; summary: string };

export const withSent = (
  sent: readonly SentComment[],
  carried: readonly CodeComment[],
  { key, summary }: SentTo,
): SentComment[] => {
  const sentAt = new Date().toISOString();

  return [
    ...sent,
    ...carried
      .filter(({ note }) => note)
      .map((item) => ({
        ...item,
        text: item.text.replace(/\n+$/, ''),
        sentTo: summary,
        sentKey: key,
        sentAt,
      })),
  ].slice(-MAX_SENT);
};

export const withoutSent = (sent: readonly SentComment[], id: string) =>
  sent.filter((item) => item.id !== id && item.replyTo?.id !== id);
