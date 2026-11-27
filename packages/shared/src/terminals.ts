import * as z from 'zod/mini';

/** The sizes a terminal takes, in cells, which the iPhone app keeps to as well. */
export const TERMINAL_LIMITS = { cols: { min: 2, max: 1000 }, rows: { min: 2, max: 500 } };

const within = ({ min, max }: { min: number; max: number }) =>
  z.int().check(z.gte(min), z.lte(max));

/** A shell's size in cells, as a terminal opens or resizes at. */
export const TerminalSizeSchema = z.object({
  cols: within(TERMINAL_LIMITS.cols),
  rows: within(TERMINAL_LIMITS.rows),
});

export type TerminalSize = z.infer<typeof TerminalSizeSchema>;

/** What's typed or pasted, as the shell reads it. */
export const TerminalInputSchema = z.object({ data: z.string() });

/**
 * The agent CLIs a terminal can start, the owner's favourite first. `mark` names the provider mark
 * the apps draw for it, when there is one.
 */
export const AGENT_CLIS = [
  { id: 'pi', name: 'Pi', command: 'pi', mark: 'pi' },
  { id: 'claude', name: 'Claude Code', command: 'claude', mark: 'claude-code' },
  { id: 'antigravity', name: 'Antigravity', command: 'agy', mark: 'antigravity' },
  { id: 'codex', name: 'Codex', command: 'codex', mark: 'openai' },
  { id: 'gemini', name: 'Gemini CLI', command: 'gemini', mark: 'google' },
  { id: 'opencode', name: 'OpenCode', command: 'opencode', mark: 'opencode' },
  { id: 'copilot', name: 'Copilot CLI', command: 'copilot', mark: 'github' },
  { id: 'cursor', name: 'Cursor Agent', command: 'cursor-agent', mark: 'cursor' },
  { id: 'amp', name: 'Amp', command: 'amp', mark: 'amp' },
] as const;

export type AgentCli = (typeof AGENT_CLIS)[number];

export const AgentIdSchema = z.enum(
  AGENT_CLIS.map(({ id }) => id) as [AgentCli['id'], ...AgentCli['id'][]],
);

/** Where a new terminal starts: home, one of the owner's projects, or where a terminal is working. */
export const AgentPlaceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('home') }),
  z.object({
    kind: z.literal('project'),
    path: z.string().check(z.minLength(1), z.maxLength(4096)),
  }),
  z.object({ kind: z.literal('here') }),
]);

export type AgentPlace = z.infer<typeof AgentPlaceSchema>;

/** A new Visor shell running an agent; `here` is the folder of the shell named by `from`. */
export const StartAgentSchema = z.object({
  agent: AgentIdSchema,
  place: AgentPlaceSchema,
  from: z.optional(z.string().check(z.maxLength(200))),
});

export type StartAgent = z.infer<typeof StartAgentSchema>;

export const AGENT_TERMINAL = /^agent-[0-9a-f]{16}$/;

/** Agent CLIs whose transcripts Visor can stream as a native chat view. */
export const CHAT_HARNESS_IDS = ['claude', 'pi', 'codex', 'antigravity', 'opencode'] as const;

export const ChatHarnessSchema = z.enum(CHAT_HARNESS_IDS);
