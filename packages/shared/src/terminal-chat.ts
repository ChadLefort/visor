import * as z from 'zod/mini';

import { RexStatusSchema } from './rex';
import { AGENT_CLIS, CHAT_HARNESS_IDS, ChatHarnessSchema } from './terminals';
import { LiveToolSchema, MessageSchema } from './types';

export const TERMINAL_CHAT_HARNESSES = CHAT_HARNESS_IDS;

export const TerminalChatHarnessSchema = ChatHarnessSchema;

export type TerminalChatHarness = z.infer<typeof TerminalChatHarnessSchema>;

export const TerminalChatInterruptSchema = z.enum(['escape', 'ctrl-c']);

export type TerminalChatInterrupt = z.infer<typeof TerminalChatInterruptSchema>;

const PROGRAM_TO_HARNESS: Record<string, TerminalChatHarness> = {
  claude: 'claude',
  pi: 'pi',
  codex: 'codex',
  agy: 'antigravity',
  antigravity: 'antigravity',
};

/** Maps a terminal foreground program name or path to its supported chat harness, if any. */
export const chatHarnessForProgram = (program: string): TerminalChatHarness | null => {
  const base = program.trim().split(/[/\\]/).pop()?.replace(/^-/, '').toLowerCase();

  return base && Object.hasOwn(PROGRAM_TO_HARNESS, base) ? PROGRAM_TO_HARNESS[base]! : null;
};

/** Display metadata and interrupt key for a supported terminal chat harness. */
export const chatHarnessInfo = (harness: TerminalChatHarness) => {
  const cli = AGENT_CLIS.find((entry) => entry.id === harness);

  if (!cli) throw new Error(`Unknown terminal chat harness: ${harness}`);

  const interrupt: TerminalChatInterrupt = harness === 'codex' ? 'ctrl-c' : 'escape';

  return { id: harness, name: cli.name, mark: cli.mark, interrupt };
};

export const TerminalChatSessionSchema = z.strictObject({
  id: z.string(),
  title: z.optional(z.string()),
  updatedAt: z.string(),
  active: z.boolean(),
});

export type TerminalChatSession = z.infer<typeof TerminalChatSessionSchema>;

export const TerminalChatStateSchema = z.enum(['ready', 'waiting', 'unsupported', 'ambiguous']);

export type TerminalChatState = z.infer<typeof TerminalChatStateSchema>;

export const TerminalChatSnapshotSchema = z.strictObject({
  harness: z.nullable(TerminalChatHarnessSchema),
  mark: z.string(),
  name: z.string(),
  interrupt: TerminalChatInterruptSchema,
  status: RexStatusSchema,
  sessionId: z.nullable(z.string()),
  model: z.optional(z.string()),
  thinking: z.optional(z.string()),
  messages: z.array(MessageSchema),
  tools: z.array(LiveToolSchema),
  hasEarlier: z.boolean(),
  candidates: z.array(TerminalChatSessionSchema),
  state: TerminalChatStateSchema,
  revision: z.int(),
});

export type TerminalChatSnapshot = z.infer<typeof TerminalChatSnapshotSchema>;

export const TERMINAL_CHAT_EVENTS = {
  snapshot: 'chat_snapshot',
  delta: 'chat_delta',
  status: 'chat_status',
} as const;

export const TerminalChatSessionIdSchema = z.string().check(
  z.regex(/^[a-zA-Z0-9._-]{1,128}$/),
  z.refine((id) => id !== '.' && id !== '..'),
);
