import * as z from 'zod/mini';

/** The sizes a terminal takes, in cells, which the iPhone app keeps to as well. */
export const TERMINAL_LIMITS = { cols: { min: 2, max: 1000 }, rows: { min: 2, max: 500 } };

const within = ({ min, max }: { min: number; max: number }) =>
  z.int().check(z.gte(min), z.lte(max));

export const TerminalSizeSchema = z.object({
  cols: within(TERMINAL_LIMITS.cols),
  rows: within(TERMINAL_LIMITS.rows),
});

export type TerminalSize = z.infer<typeof TerminalSizeSchema>;

export const TerminalInputSchema = z.object({ data: z.string() });

export const terminalInputPath = (id: string) => `/api/terminals/${encodeURIComponent(id)}/input`;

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

export const AgentIdSchema = z.enum(AGENT_CLIS.map(({ id }) => id));

export const AgentPlaceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('home') }),
  z.object({
    kind: z.literal('project'),
    path: z.string().check(z.minLength(1), z.maxLength(4096)),
  }),
  z.object({ kind: z.literal('here') }),
]);

export type AgentPlace = z.infer<typeof AgentPlaceSchema>;

export const StartAgentSchema = z.object({
  agent: AgentIdSchema,
  place: AgentPlaceSchema,
  from: z.optional(z.string().check(z.maxLength(200))),
});

export type StartAgent = z.infer<typeof StartAgentSchema>;

export const AGENT_TERMINAL = /^agent-[0-9a-f]{16}$/;

export const PANE_TERMINAL = /^pane-[0-9a-f]{16}$/;

export const PANE_SHELL_LIMIT = 16;

export const PANE_SHELLS_ROUTE = '/terminals/panes';

const PaneShellPlaceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('home') }),
  z.object({
    kind: z.literal('folder'),
    path: z.string().check(z.minLength(1), z.maxLength(4096)),
  }),
  z.object({ kind: z.literal('conversation'), key: z.string().check(z.maxLength(200)) }),
  z.object({ kind: z.literal('here'), from: z.string().check(z.maxLength(200)) }),
  z.object({
    kind: z.literal('vm'),
    folder: z.string().check(z.startsWith('/'), z.maxLength(4096)),
  }),
]);

export type PaneShellPlace = z.infer<typeof PaneShellPlaceSchema>;

export const StartPaneShellSchema = z.object({
  place: PaneShellPlaceSchema,
  host: z.uuid(),
  agent: z.optional(z.boolean()),
});

export type StartPaneShell = z.infer<typeof StartPaneShellSchema>;

export const PaneShellsQuerySchema = z.object({ host: z.uuid() });

export type PaneShell = {
  id: string;
  folder: string;
  program: string;
  busy: boolean;
  attached: boolean;
};

export type TerminalForeground = {
  program: string;
  folder: string;
  label: string;
  busy: boolean;
};

export const CHAT_HARNESS_IDS = ['claude', 'pi', 'codex', 'antigravity', 'opencode'] as const;

export const ChatHarnessSchema = z.enum(CHAT_HARNESS_IDS);
