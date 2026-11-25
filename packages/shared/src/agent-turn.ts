import * as z from 'zod/mini';

import { PermissionRequestSchema } from './agent-access';

/** Antigravity's own tools and plans, as a turn reports them. */
export const TurnStepSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('tool'),
    id: z.string(),
    title: z.string(),
    kind: z.string(),
    status: z.string(),
    output: z.optional(z.string()),
  }),
  z.object({
    type: z.literal('plan'),
    entries: z.array(z.object({ content: z.string(), status: z.string() })),
  }),
]);

export type TurnStep = z.infer<typeof TurnStepSchema>;

/** What a running turn keeps beside its reply: what the agent did, and what it waits on. */
export const TurnDetailsSchema = z.object({
  steps: z.array(TurnStepSchema),
  pending: z.optional(PermissionRequestSchema),
  /** Set once the owner's message is handed to Antigravity, which is what puts it in its session. */
  sent: z.optional(z.literal(true)),
});

export type TurnDetails = z.infer<typeof TurnDetailsSchema>;

/** The owner's answer; leaving the option out declines the question. */
export const PermissionAnswerSchema = z.object({
  id: z.string(),
  optionId: z.optional(z.string()),
});

export const AccessInputSchema = z.object({
  mode: z.string().check(z.minLength(1), z.maxLength(64)),
});

export const ANTIGRAVITY = 'antigravity';

/** Providers whose agent runs on its own, so it only answers an owner in a chat. */
const INTERACTIVE_ONLY_PROVIDERS: readonly string[] = [ANTIGRAVITY];

export const INTERACTIVE_ONLY =
  "Antigravity only answers in a chat you're in, not in workflows, crons or subagents.";

/**
 * Whether a provider can only answer an owner in a chat: workflows, crons, subagents, councils and
 * every other unattended run leave it out. The server says so in each model's `interactiveOnly`.
 */
export const interactiveOnly = (provider: string) => INTERACTIVE_ONLY_PROVIDERS.includes(provider);
