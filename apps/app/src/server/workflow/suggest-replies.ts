import type { Context } from '@earendil-works/chord/context';
import { defineTool, hook, section, ToolTask } from '@earendil-works/pi-durable';
import type { Cursor, HookApi } from '@earendil-works/pi-durable';
import { arr, obj, opt, str } from '@earendil-works/pi-schema';
import { TOOL_NAMES, toolRegistration } from '@visor/shared/tool-catalog';

import { readOwner } from './documents';
import { blockedInARow } from './repeated-blocks';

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

const NO_ANSWER = `Not shown: thinking is never shown to the owner, so they would see only the buttons and no answer. Write your full answer now as ordinary message text, and don't call ${TOOL_NAMES.suggest_replies} again this turn.`;

// The answer that made the call, found from the newest entry back; only its own results follow it.
const callingAnswer = async (callId: string, api: HookApi, context: Context) => {
  let cursor: Cursor | undefined;

  do {
    const page = await api.entries({ order: 'descending' }, 20, cursor, context);

    for (const entry of page.items) {
      for (const message of entry.model ?? []) {
        if (
          message.role === 'assistant' &&
          message.content.some((part) => part.type === 'toolCall' && part.id === callId)
        ) {
          return message;
        }
      }
    }

    cursor = page.next;
  } while (cursor);

  return undefined;
};

// Thinking isn't shown, so a turn that ends on the buttons alone leaves the owner without an answer.
// That's refused once a turn: a model that keeps its answer in thinking only does so again, so the
// next call goes through and the owner at least sees its question and replies.
export const suggestRepliesHook = hook(ToolTask, {
  beforeTool: async (call, api, context) => {
    if (call.name !== TOOL_NAMES.suggest_replies || call.parent) return undefined;

    // A subagent's call gets the tool's own refusal.
    if ((await readOwner(api, api.conversationId, context)) !== api.conversationId) {
      return undefined;
    }

    const answer = await callingAnswer(call.id, api, context);

    const answered = answer?.content.some(
      (part) => part.type === 'text' && part.text.trim() !== '',
    );

    if (answered !== false) return undefined;

    return (await blockedInARow(call.name, api, context)) === 0 ? { block: NO_ANSWER } : undefined;
  },
});

const GUIDANCE = `When you end a turn by asking the owner what to do next, like which approach to take or whether to go on, call \`${TOOL_NAMES.suggest_replies}\` with the likely answers rather than only asking in prose, and with that question in a few words as its \`question\`. Your answer goes in your message text, since the owner never sees thinking, and the call comes after it in the same message.`;

export const suggestRepliesSection = section('suggest_replies', async (input, context) =>
  input.agent.tools.some((tool) => tool.name === TOOL_NAMES.suggest_replies) &&
  (await readOwner(input.read, input.conversationId, context)) === input.conversationId
    ? GUIDANCE
    : undefined,
);
