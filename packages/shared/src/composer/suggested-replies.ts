import * as z from 'zod/mini';

import { TOOL_NAMES } from '../tools/tool-catalog';
import type { Message } from '../types';
import { MAX_PARSE_LENGTH } from '../wire';

const OfferSchema = z.object({ question: z.optional(z.string()), replies: z.array(z.unknown()) });

export const readSuggestedReplies = (input: unknown) => {
  const parsed = OfferSchema.safeParse(input);

  if (!parsed.success) return undefined;

  const replies = parsed.data.replies.flatMap((reply) =>
    typeof reply === 'string' && reply.trim() ? [reply.trim()] : [],
  );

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
      message.toolName === TOOL_NAMES.suggest_replies &&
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

    if (item.toolName !== TOOL_NAMES.suggest_replies || item.error) return false;

    if (!item.toolCallId) return true;

    return item.toolPhase === 'result'
      ? !called.has(item.toolCallId)
      : !refused.has(item.toolCallId);
  });

  if (message?.role !== 'tool') return undefined;

  const offer = readSuggestedReplies(parse(message.toolArguments));

  return offer && { id: message.id, ...offer };
};
