import * as z from 'zod/mini';

import { ChatHarnessSchema } from './terminals';

export const TerminalChatInterruptSchema = z.enum(['escape', 'ctrl-c']);

export type TerminalChatInterrupt = z.infer<typeof TerminalChatInterruptSchema>;

/** Whether a Visor shell runs an agent the chat view can follow, and which. */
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

/** A Visor shell's harness on `/api/events`, sent for each open shell as it opens and on each change. */
export const TerminalHarnessEventSchema = z.object({
  terminalId: z.string(),
  status: TerminalChatStatusSchema,
});

export type TerminalHarnessEvent = z.infer<typeof TerminalHarnessEventSchema>;
