import * as z from 'zod/mini';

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
