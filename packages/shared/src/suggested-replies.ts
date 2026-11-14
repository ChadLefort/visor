import * as z from 'zod/mini';

const OfferSchema = z.object({ question: z.optional(z.string()), replies: z.array(z.unknown()) });

/**
 * What a `suggest_replies` call offered: the replies, and the question they answer when the agent
 * gave one, which calls from before it could don't have.
 */
export const readSuggestedReplies = (input: unknown) => {
  const parsed = OfferSchema.safeParse(input);

  if (!parsed.success) return undefined;

  const replies = parsed.data.replies.flatMap((reply) =>
    typeof reply === 'string' && reply.trim() ? [reply.trim()] : [],
  );

  const question = parsed.data.question?.trim();

  return replies.length ? { replies, ...(question ? { question } : {}) } : undefined;
};
