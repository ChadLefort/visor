import * as z from 'zod/mini';

import { ContextSnapshotSchema } from './conversation';
import { ProviderUsageSnapshotSchema } from './models/provider-usage';
import { RexStatusSchema } from './rex';
import { AGENT_CLIS, CHAT_HARNESS_IDS, ChatHarnessSchema } from './terminals';
import { LiveToolSchema, MessageSchema } from './types';

export type TerminalChatHarness = z.infer<typeof ChatHarnessSchema>;

export const TerminalChatInterruptSchema = z.enum(['escape', 'ctrl-c']);

export type TerminalChatInterrupt = z.infer<typeof TerminalChatInterruptSchema>;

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

export const TerminalChatQuestionSubmitModeSchema = z.enum(['tui-menu', 'prompt']);

export type TerminalChatQuestionSubmitMode = z.infer<typeof TerminalChatQuestionSubmitModeSchema>;

export const TerminalChatQuestionSchema = z.strictObject({
  id: z.string(),
  submitMode: TerminalChatQuestionSubmitModeSchema,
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

/** Display names of every supported terminal chat harness, in `CHAT_HARNESS_IDS` order. */
export const CHAT_HARNESS_NAMES: readonly string[] = CHAT_HARNESS_IDS.map(
  (id) => AGENT_CLIS.find((cli) => cli.id === id)?.name ?? id,
);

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

export const TERMINAL_CHAT_LIMITS = {
  default: 60,
  step: 60,
  min: 1,
  streamMin: 10,
  max: 1000,
} as const;

export const COMPACT_COMMAND = '/compact';

export type TerminalChatHarnessCommands = {
  modelPicker: string;
  directModelSwitch: boolean;
  resumePicker: string;
  directResume: boolean;
};

export const DEFAULT_HARNESS_COMMANDS: TerminalChatHarnessCommands = {
  modelPicker: '/model',
  directModelSwitch: true,
  resumePicker: '/resume',
  directResume: false,
};

/** Per-harness slash command capabilities, shared with iOS via `contract.json`. */
export const TERMINAL_CHAT_COMMANDS: Record<TerminalChatHarness, TerminalChatHarnessCommands> = {
  claude: { ...DEFAULT_HARNESS_COMMANDS, directResume: true },
  pi: { ...DEFAULT_HARNESS_COMMANDS },
  codex: { ...DEFAULT_HARNESS_COMMANDS },
  antigravity: { ...DEFAULT_HARNESS_COMMANDS },
  opencode: { ...DEFAULT_HARNESS_COMMANDS, modelPicker: '/models', directModelSwitch: false },
};

const harnessCommands = (
  harness: TerminalChatHarness | null = null,
): TerminalChatHarnessCommands =>
  harness && Object.hasOwn(TERMINAL_CHAT_COMMANDS, harness)
    ? TERMINAL_CHAT_COMMANDS[harness]
    : DEFAULT_HARNESS_COMMANDS;

/** Slash command typed into a running agent CLI to open its interactive model picker. */
export const modelPickerCommand = (harness: TerminalChatHarness | null = null): string =>
  harnessCommands(harness).modelPicker;

/** Slash command typed into a running agent CLI to switch its active model directly, when supported. */
export const modelSwitchCommand = (
  modelId: string,
  harness: TerminalChatHarness | null = null,
): string | null => {
  const trimmed = modelId.trim();
  const commands = harnessCommands(harness);

  return trimmed && commands.directModelSwitch ? `${commands.modelPicker} ${trimmed}` : null;
};

/** Slash command typed into a running agent CLI to open its interactive session picker. */
export const resumePickerCommand = (harness: TerminalChatHarness | null = null): string =>
  harnessCommands(harness).resumePicker;

/** Slash command to resume a specific session directly in-TUI, when the harness supports it. */
export const resumeSessionCommand = (
  harness: TerminalChatHarness | null,
  sessionId: string,
): string | null => {
  const trimmed = sessionId.trim();
  const commands = harnessCommands(harness);

  return trimmed && commands.directResume ? `${commands.resumePicker} ${trimmed}` : null;
};

export type TerminalChatQuestionAnswer = {
  selectedIndices: number[];
  customText?: string;
};

export type TerminalChatKeyStep = { kind: 'raw'; data: string } | { kind: 'paste'; text: string };

const DOWN_ARROW = '\x1b[B';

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
  for (let move = 0; move < count; move += 1) steps.push({ kind: 'raw', data: DOWN_ARROW });
};

const pushCustomAnswer = (steps: TerminalChatKeyStep[], moves: number, custom: string) => {
  pushDownMoves(steps, moves);
  // Focusing "Type something." / "Other" activates inline input directly; a preceding Enter
  // submits an empty answer in Pi `ask_user_question` and Claude `AskUserQuestion`.
  steps.push({ kind: 'paste', text: custom }, { kind: 'raw', data: '\r' });
};

const encodeSingleMenuAnswer = (
  item: TerminalChatQuestionItem,
  answer: TerminalChatQuestionAnswer,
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
      steps.push({ kind: 'raw', data: ' ' });
      cursor = index;
    }

    if (custom) {
      pushCustomAnswer(steps, item.options.length - cursor, custom);
    } else {
      // Multi-select lists append "Type something." at N and "Next"/"Submit" at N+1; Enter on an
      // option row only toggles it, so advance to the Next/Submit sentinel row to confirm.
      pushDownMoves(steps, item.options.length + 1 - cursor);
      steps.push({ kind: 'raw', data: '\r' });
    }

    return steps;
  }

  if (custom) {
    pushCustomAnswer(steps, item.options.length, custom);

    return steps;
  }

  const chosen = answer.selectedIndices[0] ?? 0;
  const clamped = Math.min(Math.max(chosen, 0), Math.max(item.options.length - 1, 0));

  pushDownMoves(steps, clamped);
  steps.push({ kind: 'raw', data: '\r' });

  return steps;
};

/** Encodes user answers to a terminal chat question into ordered PTY keystrokes/pastes. */
export const encodeQuestionAnswers = (
  question: TerminalChatQuestion,
  answers: readonly TerminalChatQuestionAnswer[],
): TerminalChatKeyStep[] => {
  if (question.submitMode === 'prompt') {
    const text = question.questions
      .map((item, index) => formatPromptAnswer(item, answers[index] ?? { selectedIndices: [] }))
      .filter(Boolean)
      .join('\n');

    return text
      ? [
          { kind: 'paste', text },
          { kind: 'raw', data: '\r' },
        ]
      : [];
  }

  const steps: TerminalChatKeyStep[] = [];

  question.questions.forEach((item, index) => {
    steps.push(...encodeSingleMenuAnswer(item, answers[index] ?? { selectedIndices: [] }));
  });

  if (question.questions.length > 1) steps.push({ kind: 'raw', data: '\r' });

  return steps;
};

export const TerminalChatSessionSchema = z.strictObject({
  id: z.string(),
  title: z.optional(z.string()),
  updatedAt: z.string(),
});

export type TerminalChatSession = z.infer<typeof TerminalChatSessionSchema>;

export const TerminalChatStateSchema = z.enum(['ready', 'waiting', 'unsupported', 'ambiguous']);

export type TerminalChatState = z.infer<typeof TerminalChatStateSchema>;

export const TerminalChatContextSchema = ContextSnapshotSchema;

export type TerminalChatContext = z.infer<typeof TerminalChatContextSchema>;

export const TerminalChatSnapshotSchema = z.strictObject({
  harness: z.nullable(ChatHarnessSchema),
  mark: z.string(),
  name: z.string(),
  interrupt: TerminalChatInterruptSchema,
  status: RexStatusSchema,
  sessionId: z.nullable(z.string()),
  model: z.optional(z.string()),
  availableModels: z.optional(z.array(TerminalChatModelSchema)),
  context: z.optional(TerminalChatContextSchema),
  providerUsage: z.optional(z.catch(z.optional(ProviderUsageSnapshotSchema), undefined)),
  thinking: z.optional(z.string()),
  question: z.optional(TerminalChatQuestionSchema),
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
} as const;

export const TerminalChatSessionIdSchema = z.string().check(
  z.regex(/^[a-zA-Z0-9._-]{1,128}$/),
  z.refine((id) => id !== '.' && id !== '..'),
);
