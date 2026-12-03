import * as z from 'zod/mini';

import { askMode } from '../agents/ask-question';
import type { Message } from '../types';
import { MAX_PARSE_LENGTH } from '../wire';

// oxlint-disable-next-line visor/comments
// Saved suggest_replies calls list `replies`; ask calls list `options` with labels.
const OfferSchema = z.object({
  question: z.optional(z.string()),
  replies: z.optional(z.array(z.unknown())),
  options: z.optional(z.array(z.unknown())),
});

const LabelSchema = z.object({ label: z.string() });

const replyText = (reply: unknown) => {
  const text = typeof reply === 'string' ? reply : LabelSchema.safeParse(reply).data?.label;

  return text?.trim() ? [text.trim()] : [];
};

export const readSuggestedReplies = (input: unknown) => {
  const parsed = OfferSchema.safeParse(input);

  if (!parsed.success) return undefined;

  const replies = (parsed.data.replies ?? parsed.data.options ?? []).flatMap(replyText);

  const question = parsed.data.question?.trim();

  return replies.length ? { replies, ...(question ? { question } : {}) } : undefined;
};

const parse = (text: string | undefined): unknown => {
  if (!text || text.length > MAX_PARSE_LENGTH) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export type SuggestedReplies = { id: string; replies: string[]; question?: string };

const callIds = (messages: readonly Message[], phase: 'call' | 'result', failed: boolean) =>
  new Set(
    messages.flatMap((message) =>
      askMode(message) &&
      message.toolPhase === phase &&
      Boolean(message.error) === failed &&
      message.toolCallId
        ? [message.toolCallId]
        : [],
    ),
  );

export const suggestedReplies = (messages: readonly Message[]): SuggestedReplies | undefined => {
  const called = callIds(messages, 'call', false);
  const refused = callIds(messages, 'result', true);

  // A background subagent's report starts a new turn too, so the old offer is stale.
  const message = messages.findLast((item) => {
    if (item.role === 'user') return true;

    if (!askMode(item) || item.error) return false;

    if (!item.toolCallId) return true;

    return item.toolPhase === 'result'
      ? !called.has(item.toolCallId)
      : !refused.has(item.toolCallId);
  });

  if (message?.role !== 'tool' || askMode(message) !== 'replies') return undefined;

  const offer = readSuggestedReplies(parse(message.toolArguments));

  return offer && { id: message.id, ...offer };
};
