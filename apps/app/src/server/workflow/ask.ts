import type { Context } from '@earendil-works/chord/context';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { defineTool, hook, section, ToolTask } from '@earendil-works/pi-durable';
import type { Cursor, HookApi } from '@earendil-works/pi-durable';
import { arr, bool, obj, opt, str } from '@earendil-works/pi-schema';
import { TOOL_NAMES, toolRegistration } from '@visor/shared/tools/tool-catalog';

import { readOwner, requireItem } from './documents';
import { askableCommand } from './owner-command';
import { refuseSubagent } from './primary-only';
import { startsTurn } from './repeated-blocks';

const label = (maxLength: number) => str({ minLength: 1, maxLength, pattern: '\\S' });

const distinct = (labels: readonly string[], message: string) => {
  if (new Set(labels.map((item) => item.trim().toLowerCase())).size !== labels.length) {
    throw new Error(message);
  }
};

type AskInput = {
  question?: string;
  options?: { label: string; description?: string }[];
  command?: string;
};

const checkWaiting = ({ question, options, command }: AskInput) => {
  if (question === undefined) throw new Error('Give the question you wait on.');

  if (command !== undefined) {
    if (options) throw new Error('Leave out options when you pass a command.');

    askableCommand(command);

    return;
  }

  if (!options || options.length < 2) throw new Error('Give at least two options, or a command.');

  distinct(
    options.map((option) => option.label),
    'Give each option a different label.',
  );
};

const checkReplies = ({ question, options, command }: AskInput) => {
  if (command !== undefined) throw new Error('Only a waiting ask passes a command.');

  if (!options || options.length < 2 || options.length > 4) {
    throw new Error('Offer 2 to 4 replies as options.');
  }

  if (options.some((option) => option.label.length > 120 || option.description !== undefined)) {
    throw new Error('Keep replies to short labels, without descriptions.');
  }

  if (question !== undefined && question.length > 120) {
    throw new Error('Keep the question heading the replies short.');
  }

  distinct(
    options.map((option) => option.label),
    'Give each reply different words.',
  );
};

export const askTool = defineTool({
  ...toolRegistration('ask'),
  description: `Ask the owner and end your turn; they can always type their own answer, so leave out an "Other" option. Write your answer as message text first, since thinking is never shown.
- \`waiting: false\` offers 2 to 4 short replies as buttons under your answer, worded as they'd say it, like "Go with the second approach", with an optional short \`question\` like "Force push now?" heading them. Nothing waits.
- Leave \`waiting\` true only for a choice that is theirs to make and you can't go on without: 2 to 6 \`options\` with optional descriptions, and the run stops until they answer. Keep blockers for \`stage_report\`.
- To ask permission for a Jira change Visor refused, wait with the exact command as \`command\`, with --no-input so jira never stops to prompt, and leave out options: the owner sees it with Allow and Decline, and if they allow it Visor runs it once and tells you what it printed. Never run it yourself.`,
  parameters: obj({
    waiting: opt(bool({ description: 'Default true.' })),
    question: opt(label(1000)),
    options: opt(
      arr(obj({ label: label(120), description: opt(label(300)) }), {
        minItems: 2,
        maxItems: 6,
      }),
    ),
    command: opt(label(4000)),
  }),
  replay: 'safe',
  execute: async (args, api, context) => {
    await refuseSubagent(api, api.conversationId, 'ask', context);

    if (args.waiting === false) {
      checkReplies(args);

      return {
        output: [
          {
            type: 'text',
            text: "Shown under your answer. Stop here; the owner's reply is the next message.",
          },
        ],
        control: { terminate: true },
      };
    }

    checkWaiting(args);

    await api.commit(async (tx) => {
      const item = await requireItem(tx, api.conversationId);

      if (args.command === undefined) delete item.permission;
      else item.permission = { command: args.command };
    }, context);

    return {
      output: [
        { type: 'text', text: 'Asked the owner. Stop here; their answer is the next message.' },
      ],
      control: { terminate: true },
    };
  },
});

const UNWRITTEN = `Kept: these replies show as buttons under your answer once your turn ends. Thinking is never shown to the owner, so write your full answer now as ordinary message text, then end your turn without calling ${TOOL_NAMES.ask} again.`;

const thisTurn = async (callId: string, api: HookApi, context: Context) => {
  let cursor: Cursor | undefined;
  let answer: AssistantMessage | undefined;

  do {
    const page = await api.entries({ order: 'descending' }, 20, cursor, context);

    for (const entry of page.items) {
      if (startsTurn(entry)) return { answer, kept: false };

      for (const message of entry.model ?? []) {
        if (
          message.role === 'toolResult' &&
          message.toolName === TOOL_NAMES.ask &&
          !message.isError
        ) {
          return { answer, kept: true };
        }

        if (
          message.role === 'assistant' &&
          message.content.some((part) => part.type === 'toolCall' && part.id === callId)
        ) {
          answer = message;
        }
      }
    }

    cursor = page.next;
  } while (cursor);

  return { answer, kept: false };
};

// oxlint-disable-next-line visor/comments
// Thinking isn't shown, so a turn that ended on the buttons alone would leave the owner without an
// answer. The first such call this turn keeps its replies and goes on for the answer; a model that
// keeps its answer in thinking only does so again, so the next one ends the turn on the buttons.
export const askHook = hook(ToolTask, {
  afterTool: async (call, result, api, context) => {
    if (
      call.name !== TOOL_NAMES.ask ||
      call.arguments.waiting !== false ||
      call.parent ||
      result.isError
    ) {
      return undefined;
    }

    const { answer, kept } = await thisTurn(call.id, api, context);

    const answered = answer?.content.some(
      (part) => part.type === 'text' && part.text.trim() !== '',
    );

    if (kept || answered !== false) return undefined;

    return {
      ...result,
      output: [{ type: 'text', text: UNWRITTEN }],
      control: { terminate: false },
    };
  },
});

const GUIDANCE = `When you end a turn by asking the owner what to do next, like which approach to take or whether to go on, call \`${TOOL_NAMES.ask}\` with \`waiting: false\`, the likely answers as its \`options\` and that question in a few words as its \`question\`, rather than only asking in prose.`;

export const askSection = section('suggest_replies', async (input, context) =>
  input.agent.tools.some((tool) => tool.name === TOOL_NAMES.ask) &&
  (await readOwner(input.read, input.conversationId, context)) === input.conversationId
    ? GUIDANCE
    : undefined,
);
