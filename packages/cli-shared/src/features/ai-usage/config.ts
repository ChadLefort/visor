import { z } from 'zod';

export const aiUsageSchema = z.object({
  anthropic: z.boolean().default(true),
  'claude-code': z.boolean().default(true),
});

export type AiUsageConfig = z.output<typeof aiUsageSchema>;

export const AI_USAGE_DEFAULTS = aiUsageSchema.parse({});
