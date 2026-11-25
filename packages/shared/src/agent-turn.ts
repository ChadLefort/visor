import * as z from 'zod/mini';

import { PermissionRequestSchema } from './agent-access';

export const TurnStepSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('tool'),
    id: z.string(),
    title: z.string(),
    kind: z.string(),
    status: z.string(),
    output: z.optional(z.string()),
    path: z.optional(z.string()),
    input: z.optional(z.record(z.string(), z.unknown())),
    edits: z.optional(z.array(z.object({ before: z.string(), after: z.string() }))),
  }),
  z.object({
    type: z.literal('plan'),
    entries: z.array(z.object({ content: z.string(), status: z.string() })),
  }),
]);

export type TurnStep = z.infer<typeof TurnStepSchema>;

export const TurnDetailsSchema = z.object({
  steps: z.array(TurnStepSchema),
  pending: z.optional(PermissionRequestSchema),
  /** Set once the owner's message is handed to Antigravity, which is what puts it in its session. */
  sent: z.optional(z.literal(true)),
});

export type TurnDetails = z.infer<typeof TurnDetailsSchema>;

export const PermissionAnswerSchema = z.object({
  id: z.string(),
  optionId: z.optional(z.string()),
});

export const ANTIGRAVITY = 'antigravity';
