import { z } from 'zod';

/** The org whose included AI credits Copilot's usage shows, and how many it gets each month. */
const copilotCreditsSchema = z.object({ org: z.string().min(1), limit: z.number().positive() });

export type CopilotCredits = z.output<typeof copilotCreditsSchema>;

/** Each provider's switch in config.json, and the Copilot org a build reads. */
export const aiUsageSchema = z.object({
  openai: z.boolean().default(true),
  copilot: z.boolean().default(true),
  /** Anthropic through Pi's login. */
  anthropic: z.boolean().default(true),
  /** Anthropic through Claude Code's login. */
  'claude-code': z.boolean().default(true),
  /** Without one, Copilot reports itself not configured. */
  copilot_credits: copilotCreditsSchema.optional(),
});

/** Every provider on, as a new config file lists them. */
export const AI_USAGE_DEFAULTS = aiUsageSchema.parse({});
