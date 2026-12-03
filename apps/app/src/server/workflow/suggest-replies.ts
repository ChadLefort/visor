import type { Context } from '@earendil-works/chord/context';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { defineTool, hook, section, ToolTask } from '@earendil-works/pi-durable';
import type { Cursor, HookApi } from '@earendil-works/pi-durable';
import { arr, obj, opt, str } from '@earendil-works/pi-schema';
import { TOOL_NAMES, toolRegistration } from '@visor/shared/tools/tool-catalog';

import { readOwner } from './documents';
import { startsTurn } from './repeated-blocks';

export const suggestRepliesTool = defineTool({
  ...toolRegistration('suggest_replies'),
  description:
    'Offer the owner 2 to 4 short replies as buttons under your answer, each worded as they would say it, like "Go with the second approach". Set `question` to the short question they answer, like "Force push now?", which heads the buttons. Picking one sends it as their next message, and they can still type their own. Write your answer as ordinary message text, since thinking is never shown, then call this after it in the same message; it ends your turn. For a choice you can\'t continue without, use `ask_question` instead.',
  parameters: obj({
    question: opt(str({ minLength: 1, maxLength: 120, pattern: '\\S' })),
    replies: arr(str({ minLength: 1, maxLength: 120, pattern: '\\S' }), {
      minItems: 2,
      maxItems: 4,
    }),
  }),
  replay: 'safe',
  execute: async (args, api, context) => {
    // A subagent answers its primary, not the owner, so nobody would see them.
    if ((await readOwner(api, api.conversationId, context)) !== api.conversationId) {
      throw new Error(
        'Only the main conversation suggests replies. Put the choices in your report.',
      );
    }

    const replies = new Set(args.replies.map((reply) => reply.trim().toLowerCase()));

    if (replies.size !== args.replies.length) throw new Error('Give each reply different words.');

    return {
      output: [
        {
          type: 'text',
          text: "Shown under your answer. Stop here; the owner's reply is the next message.",
        },
      ],
      control: { terminate: true },
    };
  },
});

const UNWRITTEN = `Kept: these replies show as buttons under your answer once your turn ends. Thinking is never shown to the owner, so write your full answer now as ordinary message text, then end your turn without calling ${TOOL_NAMES.suggest_replies} again.`;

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
          message.toolName === TOOL_NAMES.suggest_replies &&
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
export const suggestRepliesHook = hook(ToolTask, {
  afterTool: async (call, result, api, context) => {
    if (call.name !== TOOL_NAMES.suggest_replies || call.parent || result.isError) return undefined;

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

const GUIDANCE = `When you end a turn by asking the owner what to do next, like which approach to take or whether to go on, call \`${TOOL_NAMES.suggest_replies}\` with the likely answers rather than only asking in prose, and with that question in a few words as its \`question\`. Your answer goes in your message text, since the owner never sees thinking, and the call comes after it in the same message.`;

export const suggestRepliesSection = section('suggest_replies', async (input, context) =>
  input.agent.tools.some((tool) => tool.name === TOOL_NAMES.suggest_replies) &&
  (await readOwner(input.read, input.conversationId, context)) === input.conversationId
    ? GUIDANCE
    : undefined,
);
