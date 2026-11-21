import { z } from 'zod';

/** Switches in config.json for the accounts visor reads itself; Pi's providers are always read. */
export const aiUsageSchema = z.object({
  /** Anthropic through Pi's login. */
  anthropic: z.boolean().default(true),
  /** Anthropic through Claude Code's login. */
  'claude-code': z.boolean().default(true),
});

/** Every provider on, as a new config file lists them. */
export const AI_USAGE_DEFAULTS = aiUsageSchema.parse({});
