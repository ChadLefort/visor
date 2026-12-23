import * as z from 'zod/mini';

import { ClaudeArtifactSchema } from '../chats/artifacts';
import { ContextSnapshotSchema } from '../chats/conversation';
import { LiveToolSchema, MessageSchema } from '../chats/transcript';
import { SLASH_COMMANDS } from '../composer/slash-commands';
import { ThinkingLevelSchema } from '../models/model-options';
import type { ThinkingLevel } from '../models/model-options';
import { ProviderUsageSnapshotSchema } from '../models/provider-usage';
import { RexStatusSchema } from '../rex/rex';
import { RexPromptIdSchema } from '../rex/rex-prompt';
import {
  CLAUDE_COMMANDS,
  CODEX_COMMANDS,
  OPENCODE_COMMANDS,
  PI_COMMANDS,
} from './terminal-agent-commands';
import { TerminalChatInterruptSchema } from './terminal-harness';
import type { TerminalChatInterrupt } from './terminal-harness';
import { AGENT_CLIS, CHAT_HARNESS_IDS, ChatHarnessSchema } from './terminals';

export type TerminalChatHarness = z.infer<typeof ChatHarnessSchema>;

export const TerminalChatKeySchema = z.enum(['enter', 'escape', 'ctrl-c', 'down', 'space', 'tab']);

export type TerminalChatKey = z.infer<typeof TerminalChatKeySchema>;

export const TerminalChatKeyStepSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('paste'), text: z.string().check(z.maxLength(100_000)) }),
  z.strictObject({ kind: z.literal('key'), key: TerminalChatKeySchema }),
]);

export type TerminalChatKeyStep = z.infer<typeof TerminalChatKeyStepSchema>;

export const TerminalChatSentSchema = z.strictObject({
  text: z.string().check(z.maxLength(100_000)),
  images: z.int().check(z.minimum(0), z.maximum(512)),
});

export type TerminalChatSent = z.infer<typeof TerminalChatSentSchema>;

export const TerminalChatQueuedSchema = z.extend(TerminalChatSentSchema, {
  id: z.string(),
  // oxlint-disable-next-line visor/comments -- what Claude Code does with its queue on Esc
  /** The agent put it back in its input box, so it goes with the next message sent. */
  handedBack: z.optional(z.literal(true)),
  sending: z.optional(z.literal(true)),
});

export type TerminalChatQueued = z.infer<typeof TerminalChatQueuedSchema>;

export const TerminalChatKeyStepsSchema = z.strictObject({
  steps: z.array(TerminalChatKeyStepSchema).check(z.minLength(1), z.maxLength(512)),
  message: z.optional(TerminalChatSentSchema),
});

export const TerminalChatModelSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
});

export type TerminalChatModel = z.infer<typeof TerminalChatModelSchema>;

export const TerminalChatQuestionOptionSchema = z.strictObject({
  label: z.string(),
  description: z.optional(z.string()),
});

export type TerminalChatQuestionOption = z.infer<typeof TerminalChatQuestionOptionSchema>;

export const TerminalChatQuestionItemSchema = z.strictObject({
  question: z.string(),
  header: z.optional(z.string()),
  multiSelect: z.optional(z.boolean()),
  options: z.array(TerminalChatQuestionOptionSchema),
});

export type TerminalChatQuestionItem = z.infer<typeof TerminalChatQuestionItemSchema>;

/** `tui-menu` for Claude Code, Pi and Codex menus, `tui-form` for OpenCode's form, `prompt` as a message. */
export const TerminalChatQuestionSubmitModeSchema = z.enum(['tui-menu', 'tui-form', 'prompt']);

export type TerminalChatQuestionSubmitMode = z.infer<typeof TerminalChatQuestionSubmitModeSchema>;

export const TerminalChatQuestionSchema = z.strictObject({
  id: z.string(),
  submitMode: TerminalChatQuestionSubmitModeSchema,
  /** Whether a review follows the last answer; unset, after several questions or a form's multi-select. */
  confirm: z.optional(z.boolean()),
  questions: z.array(TerminalChatQuestionItemSchema).check(z.minLength(1)),
});

export type TerminalChatQuestion = z.infer<typeof TerminalChatQuestionSchema>;

const CHAT_HARNESS_SET = new Set<string>(CHAT_HARNESS_IDS);

const PROGRAM_TO_HARNESS: Record<string, TerminalChatHarness> = Object.fromEntries(
  AGENT_CLIS.filter((cli): cli is (typeof AGENT_CLIS)[number] & { id: TerminalChatHarness } =>
    CHAT_HARNESS_SET.has(cli.id),
  ).flatMap((cli) => [
    [cli.id, cli.id],
    [cli.command, cli.id],
  ]),
);

export const CHAT_HARNESS_NAMES: readonly string[] = CHAT_HARNESS_IDS.map(
  (id) => AGENT_CLIS.find((cli) => cli.id === id)?.name ?? id,
);

export const chatHarnessForProgram = (program: string): TerminalChatHarness | null => {
  const base = program.trim().split(/[/\\]/).pop()?.replace(/^-/, '').toLowerCase();

  return (
    (base && Object.hasOwn(PROGRAM_TO_HARNESS, base) ? PROGRAM_TO_HARNESS[base] : undefined) ?? null
  );
};

export const chatHarnessInfo = (harness: TerminalChatHarness) => {
  const cli = AGENT_CLIS.find((entry) => entry.id === harness);

  if (!cli) throw new Error(`Unknown terminal chat harness: ${harness}`);

  return {
    id: harness,
    name: cli.name,
    mark: cli.mark,
    interrupt: harnessCommands(harness).interrupt,
  };
};

export const TERMINAL_CHAT_LIMITS = {
  default: 150,
  step: 200,
  min: 1,
  streamMin: 10,
  max: 1000,
  loadAheadScreens: 3,
} as const;

export const COMPACT_COMMAND = '/compact';

export type AgentCommand = {
  name: string;
  description: string;
  argument?: string;
  showsInTerminal?: true;
};

export type TerminalMenuItem = {
  name: string;
  description: string;
  typed: string;
  argument?: string;
  showsInTerminal?: true;
  searchOnly?: true;
  thinking?: true;
};

export type TerminalChatHarnessCommands = {
  interrupt: TerminalChatInterrupt;
  modelPicker: string;
  directModelSwitch: boolean;
  resumePicker: string;
  directResume: boolean;
  /**
   * The command that picks how hard the agent thinks, and the levels it takes after a space. With
   * no levels it only opens the agent's own picker. Left out where the agent has no such command.
   */
  thinking?: { command: string; levels: readonly ThinkingLevel[] };
  menu: readonly AgentCommand[];
};

export const DEFAULT_HARNESS_COMMANDS: TerminalChatHarnessCommands = {
  interrupt: 'escape',
  modelPicker: '/model',
  directModelSwitch: true,
  resumePicker: '/resume',
  directResume: false,
  menu: [],
};

export const TERMINAL_CHAT_COMMANDS: Record<TerminalChatHarness, TerminalChatHarnessCommands> = {
  claude: {
    ...DEFAULT_HARNESS_COMMANDS,
    directResume: true,
    menu: CLAUDE_COMMANDS,
    // Claude Code also keeps the level as the default for its new sessions.
    thinking: { command: '/effort', levels: ['low', 'medium', 'high', 'xhigh', 'max'] },
  },
  pi: {
    ...DEFAULT_HARNESS_COMMANDS,
    menu: PI_COMMANDS,
    thinking: {
      command: '/thinking',
      levels: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
    },
  },
  // Codex picks the reasoning effort in its model menu, after the model.
  codex: {
    ...DEFAULT_HARNESS_COMMANDS,
    interrupt: 'ctrl-c',
    menu: CODEX_COMMANDS,
    thinking: { command: '/model', levels: [] },
  },
  antigravity: { ...DEFAULT_HARNESS_COMMANDS },
  // OpenCode's variants are each model's own, so only its `/variants` menu lists them.
  opencode: {
    ...DEFAULT_HARNESS_COMMANDS,
    modelPicker: '/models',
    directModelSwitch: false,
    menu: OPENCODE_COMMANDS,
    thinking: { command: '/variants', levels: [] },
  },
};

const harnessCommands = (
  harness: TerminalChatHarness | null = null,
): TerminalChatHarnessCommands =>
  harness && Object.hasOwn(TERMINAL_CHAT_COMMANDS, harness)
    ? TERMINAL_CHAT_COMMANDS[harness]
    : DEFAULT_HARNESS_COMMANDS;

const THINKING_ITEM: TerminalMenuItem = {
  name: 'thinking',
  description: SLASH_COMMANDS.thinking.description,
  typed: '/thinking',
  argument: '[level]',
  thinking: true,
};

export const terminalMenu = (harness: TerminalChatHarness | null): TerminalMenuItem[] => {
  const { menu, thinking } = harnessCommands(harness);
  const own = menu.map((command) => ({ ...command, typed: `/${command.name}` }));

  return thinking && !menu.some((command) => command.name === 'thinking')
    ? [THINKING_ITEM, ...own]
    : own;
};

export const modelPickerCommand = (harness: TerminalChatHarness | null = null): string =>
  harnessCommands(harness).modelPicker;

export const modelSwitchCommand = (
  modelId: string,
  harness: TerminalChatHarness | null = null,
): string | null => {
  const trimmed = modelId.trim();
  const commands = harnessCommands(harness);

  return trimmed && commands.directModelSwitch ? `${commands.modelPicker} ${trimmed}` : null;
};

export const resumePickerCommand = (harness: TerminalChatHarness | null = null): string =>
  harnessCommands(harness).resumePicker;

export const resumeSessionCommand = (
  harness: TerminalChatHarness | null,
  sessionId: string,
): string | null => {
  const trimmed = sessionId.trim();
  const commands = harnessCommands(harness);

  return trimmed && commands.directResume ? `${commands.resumePicker} ${trimmed}` : null;
};

export const terminalThinkingCommand = (
  harness: TerminalChatHarness | null,
  argument: string,
): { command: string } | { error: string } | undefined => {
  const thinking = harnessCommands(harness).thinking;
  const typed = argument.trim().toLowerCase();

  if (!thinking) return undefined;

  if (!typed) return { command: thinking.command };

  if (thinking.levels.some((level) => level === typed)) {
    return { command: `${thinking.command} ${typed}` };
  }

  return {
    error: thinking.levels.length
      ? `Use one of: ${thinking.levels.join(', ')}.`
      : `Pick the level in ${thinking.command}.`,
  };
};

export type TerminalChatQuestionAnswer = {
  selectedIndices: number[];
  customText?: string;
};

const DOWN: TerminalChatKeyStep = { kind: 'key', key: 'down' };
const ENTER: TerminalChatKeyStep = { kind: 'key', key: 'enter' };
const TAB: TerminalChatKeyStep = { kind: 'key', key: 'tab' };

const formatPromptAnswer = (
  item: TerminalChatQuestionItem,
  answer: TerminalChatQuestionAnswer,
): string => {
  const parts = answer.selectedIndices
    .map((index) => item.options[index]?.label)
    .filter((label): label is string => Boolean(label));

  const custom = answer.customText?.trim();

  if (custom) parts.push(custom);

  return parts.join(', ');
};

const pushDownMoves = (steps: TerminalChatKeyStep[], count: number) => {
  for (let move = 0; move < count; move += 1) steps.push(DOWN);
};

const pushCustomAnswer = (steps: TerminalChatKeyStep[], moves: number, custom: string) => {
  pushDownMoves(steps, moves);
  // Focusing "Type something." / "Other" activates inline input directly; a preceding Enter
  // submits an empty answer in Pi `ask_user_question` and Claude `AskUserQuestion`.
  steps.push({ kind: 'paste', text: custom }, ENTER);
};

const encodeSingleMenuAnswer = (
  item: TerminalChatQuestionItem,
  answer: TerminalChatQuestionAnswer,
  form: boolean,
): TerminalChatKeyStep[] => {
  const steps: TerminalChatKeyStep[] = [];
  const custom = answer.customText?.trim();

  if (item.multiSelect) {
    const indices = [...new Set(answer.selectedIndices)]
      .filter((index) => index >= 0 && index < item.options.length)
      .toSorted((a, b) => a - b);

    let cursor = 0;

    for (const index of indices) {
      pushDownMoves(steps, index - cursor);
      steps.push({ kind: 'key', key: 'space' });
      cursor = index;
    }

    if (custom) {
      pushCustomAnswer(steps, item.options.length - cursor, custom);
    } else if (!form) {
      // Multi-select lists append "Type something." at N and "Next"/"Submit" at N+1; Enter on an
      // option row only toggles it, so advance to the Next/Submit sentinel row to confirm.
      pushDownMoves(steps, item.options.length + 1 - cursor);
      steps.push(ENTER);
    }

    // A form's multi-select only toggles on Enter or Space, and moves on with Tab.
    if (form) steps.push(TAB);

    return steps;
  }

  if (custom) {
    pushCustomAnswer(steps, item.options.length, custom);

    return steps;
  }

  const chosen = answer.selectedIndices[0] ?? 0;
  const clamped = Math.min(Math.max(chosen, 0), Math.max(item.options.length - 1, 0));

  pushDownMoves(steps, clamped);
  steps.push(ENTER);

  return steps;
};

export const encodeQuestionAnswers = (
  question: TerminalChatQuestion,
  answers: readonly TerminalChatQuestionAnswer[],
): TerminalChatKeyStep[] => {
  if (question.submitMode === 'prompt') {
    const text = question.questions
      .map((item, index) => formatPromptAnswer(item, answers[index] ?? { selectedIndices: [] }))
      .filter(Boolean)
      .join('\n');

    return text ? [{ kind: 'paste', text }, ENTER] : [];
  }

  const steps: TerminalChatKeyStep[] = [];
  const form = question.submitMode === 'tui-form';

  question.questions.forEach((item, index) => {
    steps.push(...encodeSingleMenuAnswer(item, answers[index] ?? { selectedIndices: [] }, form));
  });

  const confirms =
    question.confirm ??
    (question.questions.length > 1 ||
      (form && question.questions.some((item) => item.multiSelect)));

  if (confirms) steps.push(ENTER);

  return steps;
};

const TerminalChatSessionSchema = z.strictObject({
  id: z.string(),
  title: z.optional(z.string()),
  label: z.string(),
  updatedAt: z.string(),
});

export type TerminalChatSession = z.infer<typeof TerminalChatSessionSchema>;

export const TerminalChatStateSchema = z.enum(['ready', 'waiting', 'unsupported', 'ambiguous']);

export type TerminalChatState = z.infer<typeof TerminalChatStateSchema>;

export const TerminalChatAgentStateSchema = z.enum(['running', 'done', 'failed', 'stopped']);

export type TerminalChatAgentState = z.infer<typeof TerminalChatAgentStateSchema>;

export const TerminalChatAgentSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  description: z.optional(z.string()),
  state: TerminalChatAgentStateSchema,
});

export type TerminalChatAgent = z.infer<typeof TerminalChatAgentSchema>;

export const TerminalChatWorkflowSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  state: TerminalChatAgentStateSchema,
  progress: z.string(),
  agents: z.array(TerminalChatAgentSchema),
});

export type TerminalChatWorkflow = z.infer<typeof TerminalChatWorkflowSchema>;

export const TerminalChatApprovalSchema = z.strictObject({
  title: z.string(),
  detail: z.optional(z.string()),
});

export type TerminalChatApproval = z.infer<typeof TerminalChatApprovalSchema>;

export const TerminalChatSnapshotSchema = z.strictObject({
  harness: z.nullable(ChatHarnessSchema),
  mark: z.string(),
  name: z.string(),
  interrupt: TerminalChatInterruptSchema,
  /**
   * What the agent shown is doing: Rex reports a session's, and a subagent's transcript says its own.
   * A Visor shell's session has none.
   */
  status: z.optional(RexStatusSchema),
  promptId: z.optional(RexPromptIdSchema),
  error: z.optional(z.string()),
  sessionId: z.nullable(z.string()),
  agentId: z.nullable(z.string()),
  agents: z.array(TerminalChatAgentSchema),
  workflows: z.optional(z.array(TerminalChatWorkflowSchema)),
  model: z.optional(z.string()),
  availableModels: z.optional(z.array(TerminalChatModelSchema)),
  context: z.optional(ContextSnapshotSchema),
  providerUsage: z.optional(z.catch(z.optional(ProviderUsageSnapshotSchema), undefined)),
  thinkingLevel: z.optional(ThinkingLevelSchema),
  question: z.optional(TerminalChatQuestionSchema),
  approval: z.optional(TerminalChatApprovalSchema),
  messages: z.array(MessageSchema),
  artifacts: z.optional(z.array(ClaudeArtifactSchema)),
  queued: z.array(TerminalChatQueuedSchema),
  canSendNow: z.optional(z.boolean()),
  tools: z.array(LiveToolSchema),
  hasEarlier: z.boolean(),
  candidates: z.array(TerminalChatSessionSchema),
  state: TerminalChatStateSchema,
  revision: z.int(),
});

export type TerminalChatSnapshot = z.infer<typeof TerminalChatSnapshotSchema>;

export const TERMINAL_CHAT_EVENTS = {
  snapshot: 'chat_snapshot',
} as const;

export const TerminalChatSessionIdSchema = z.string().check(
  z.regex(/^[a-zA-Z0-9._-]{1,128}$/),
  z.refine((id) => id !== '.' && id !== '..'),
);

export const TerminalChatStreamQuerySchema = z.object({
  sessionId: z.optional(TerminalChatSessionIdSchema),
  agentId: z.optional(TerminalChatSessionIdSchema),
  limit: z._default(
    z.pipe(
      z.coerce.number().check(z.int(), z.minimum(TERMINAL_CHAT_LIMITS.min)),
      z.transform((limit) =>
        Math.min(Math.max(limit, TERMINAL_CHAT_LIMITS.streamMin), TERMINAL_CHAT_LIMITS.max),
      ),
    ),
    TERMINAL_CHAT_LIMITS.default,
  ),
});

export type TerminalChatStreamQuery = z.output<typeof TerminalChatStreamQuerySchema>;
