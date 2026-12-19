import * as z from 'zod/mini';

import { AmountSchema } from '../wire';

export const SessionModelUsageSchema = z.object({
  provider: z.string(),
  modelId: z.string(),
  tokens: z.number(),
  cost: z.number(),
  costLabel: z.string(),
});

export type SessionModelUsage = z.infer<typeof SessionModelUsageSchema>;

/** `input` is only what the cache didn't cover. `cost` is at API prices, even on a subscription. */
export const SessionUsageSchema = z.object({
  input: AmountSchema,
  output: AmountSchema,
  cacheRead: z.number(),
  cacheWrite: z.number(),
  /** Thinking tokens, already part of `output`, when a provider reports them. */
  reasoning: z.optional(z.number()),
  cost: AmountSchema,
  costLabel: z.string(),
  cacheHitPercent: z.optional(z.number()),
  models: z.array(SessionModelUsageSchema),
});

export type SessionUsage = z.infer<typeof SessionUsageSchema>;

export const CacheMissesSchema = z.object({
  count: z.number(),
  cost: z.number(),
  costLabel: z.string(),
});

export type CacheMisses = z.infer<typeof CacheMissesSchema>;

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const costLabel = (cost: number) =>
  cost > 0 && cost < 0.01 ? '<$0.01' : dollars.format(cost);
