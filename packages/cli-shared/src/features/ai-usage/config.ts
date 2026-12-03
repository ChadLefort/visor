import { z } from 'zod';

/** Switches in config.json for the accounts visor reads itself; Pi's providers are always read. */
export const aiUsageSchema = z.object({
  anthropic: z.boolean().default(true),
  'claude-code': z.boolean().default(true),
});

export type AiUsageConfig = z.output<typeof aiUsageSchema>;

export const AI_USAGE_DEFAULTS = aiUsageSchema.parse({});
