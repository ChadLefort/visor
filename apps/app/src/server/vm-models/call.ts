import { CACHE_RETENTIONS, THINKING_LEVELS } from '@earendil-works/pi-ai/providers/model-schema';
import * as z from 'zod/mini';

import { HistorySchema } from './history';
import { hasFewValues } from './limits';

export const CALL_BYTES = 64 * 1024 * 1024;

export const PING_MS = 15_000;

export const PING = ': waiting\n\n';

const budget = z.optional(z.int().check(z.positive()));

const CallSchema = z.object({
  chat: z.optional(z.string().check(z.maxLength(200))),
  fast: z.boolean(),
  call: z.object({
    model: z.object({ provider: z.string(), id: z.string() }),
    context: HistorySchema,
    options: z.object({
      temperature: z.optional(z.number()),
      maxTokens: budget,
      reasoning: z.optional(z.enum(THINKING_LEVELS)),
      cacheRetention: z.optional(z.enum(CACHE_RETENTIONS)),
      sessionId: z.optional(z.string().check(z.regex(/^[\w-]{1,48}$/))),
      thinkingBudgets: z.optional(
        z.object({ minimal: budget, low: budget, medium: budget, high: budget }),
      ),
    }),
  }),
});

export const ModelCallSchema = z.pipe(z.unknown().check(z.refine(hasFewValues)), CallSchema);

export type ModelCall = z.infer<typeof ModelCallSchema>;

export const WaitingCallsSchema = z.object({
  calls: z.array(z.string().check(z.regex(/^[\w-]{1,64}$/))).check(z.maxLength(1000)),
});
