import * as z from 'zod/mini';

import { ChatHarnessSchema } from './terminals';

export const TerminalChatInterruptSchema = z.enum(['escape', 'ctrl-c']);

export type TerminalChatInterrupt = z.infer<typeof TerminalChatInterruptSchema>;

export const TerminalChatStatusSchema = z.union([
  z.strictObject({ harness: z.null() }),
  z.strictObject({
    harness: ChatHarnessSchema,
    mark: z.string(),
    name: z.string(),
    interrupt: TerminalChatInterruptSchema,
  }),
]);

export type TerminalChatStatus = z.infer<typeof TerminalChatStatusSchema>;

export const TerminalHarnessEventSchema = z.object({
  terminalId: z.string(),
  status: TerminalChatStatusSchema,
});

export type TerminalHarnessEvent = z.infer<typeof TerminalHarnessEventSchema>;
