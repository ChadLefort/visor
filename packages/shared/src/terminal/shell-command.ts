import * as z from 'zod/mini';

import { MAX_MESSAGE_LENGTH } from '../chats/messages';

export const ShellCommandInputSchema = z.strictObject({
  command: z.string().check(
    z.minLength(1),
    z.maxLength(MAX_MESSAGE_LENGTH),
    z.refine((s) => !!s.trim()),
  ),
  shared: z.boolean(),
  requestId: z.string().check(z.uuid()),
});

export type ShellCommandInput = z.infer<typeof ShellCommandInputSchema>;

export const ShellCommandSchema = z.object({
  ...ShellCommandInputSchema.shape,
  output: z.string(),
  truncated: z.boolean(),
  status: z.enum(['running', 'done', 'stopped', 'failed']),
  exitCode: z.nullable(z.number()),
  startedAt: z.number(),
  durationMs: z.number(),
});

export type ShellCommand = z.infer<typeof ShellCommandSchema>;
