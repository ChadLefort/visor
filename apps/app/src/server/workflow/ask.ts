import type { Context } from '@earendil-works/chord/context';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { defineTool, hook, section, ToolTask } from '@earendil-works/pi-durable';
import type { Cursor, HookApi } from '@earendil-works/pi-durable';
import { arr, bool, obj, opt, str } from '@earendil-works/pi-schema';
import { TOOL_NAMES, toolRegistration } from '@visor/shared/tools/tool-catalog';

import { JIRA_CHANGE_FORMS, parseJiraChange } from '~/server/jira/changes';
import { NO_JIRA_SANDBOXED } from '~/server/jira/move-rule';

import { readOwner, requireItem } from './documents';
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

const NO_CHANGES_FROM_VM =
  'Visor makes no Jira changes for an agent in a VM. Say in your answer what the owner should change.';

const checkWaiting = ({ question, options, command }: AskInput, inVm: boolean) => {
  if (question === undefined) throw new Error('Give the question you wait on.');

  if (command !== undefined) {
    if (inVm) throw new Error(NO_CHANGES_FROM_VM);

    if (options) throw new Error('Leave out options when you pass a command.');

    parseJiraChange(command);

    return;
  }

  if (!options || options.length < 2) {
    throw new Error(`Give at least two options${inVm ? '' : ', or a Jira change as command'}.`);
  }

  distinct(
    options.map((option) => option.label),
    'Give each option a different label.',
  );
};

const checkReplies = ({ question, options, command }: AskInput) => {
  if (command !== undefined) throw new Error('Only a waiting ask passes a command.');

  if (!options || options.length > 4) {
    throw new Error('Offer 1 to 4 replies as options.');
  }

  if (question !== undefined && question.length > 120) {
    throw new Error('Keep the question heading the replies short.');
  }

  distinct(
    options.map((option) => option.label),
    'Give each reply different words.',
  );
};

const JIRA_CHANGES = `
- To ask permission for a Jira change, wait with that one change as \`command\`, and leave out options. The owner sees it word for word with Allow and Decline, and if they allow it Visor makes it once and tells you how it went. Write it in one of these forms: ${JIRA_CHANGE_FORMS}. Markdown works in TEXT, and a new ticket's description goes on the lines below its summary.`;

export const createAskTool = ({ inVm }: { inVm: boolean }) =>
  defineTool({
    ...toolRegistration('ask'),
    description: `Ask the owner and end your turn; they can always type their own answer, so leave out an "Other" option.
- \`waiting: false\` offers 1 to 4 \`options\` as buttons under your answer, each only a \`label\` worded as they'd say it, like { label: "Go with the second approach" }, with an optional \`question\` of at most 120 characters like "Force push now?" heading them. Nothing waits. Write the answer as message text before the call. If you used another tool this turn, make the call with no text before it and write the answer after it instead, since longer text ahead of a call doesn't reach the owner then.
- Leave \`waiting\` true only for a choice that is theirs to make and you can't go on without: 2 to 6 \`options\` with optional descriptions, and the run stops until they answer. Put all they need to decide in \`question\` and the descriptions. Keep blockers for \`stage\`.${inVm ? '' : JIRA_CHANGES}`,
    parameters: obj({
      waiting: opt(bool({ description: 'Default true.' })),
      question: opt(label(1000)),
      options: opt(
        arr(obj({ label: label(120), description: opt(label(300)) }), {
          minItems: 1,
          maxItems: 6,
        }),
      ),
      command: opt(label(4000)),
    }),
    callers: ['model'],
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

      checkWaiting(args, inVm);

      await api.commit(async (tx) => {
        const item = await requireItem(tx, api.conversationId);

        if (args.command !== undefined && item.sandboxed) throw new Error(NO_JIRA_SANDBOXED);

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

const UNWRITTEN = `Kept: these replies show as buttons under your answer once your turn ends. The owner has seen no answer yet, so write all of it now as ordinary message text, with everything the buttons refer to, then end your turn without calling ${TOOL_NAMES.ask} again.`;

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

// oxlint-disable-next-line visor/comments -- https://platform.claude.com/docs/en/build-with-claude/thinking/progress-updates
// Since Opus 5.5, Claude's API returns text over a sentence or two ahead of a later call as a summary in
// a thinking block, which isn't shown. A turn ending on the buttons alone would leave the owner no
// answer. Only the first such call goes on, since a model that kept its answer in thinking does so again.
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

export const askSection = section('ask', async (input, context) =>
  input.agent.tools.some((tool) => tool.name === TOOL_NAMES.ask) &&
  (await readOwner(input.read, input.conversationId, context)) === input.conversationId
    ? GUIDANCE
    : undefined,
);
