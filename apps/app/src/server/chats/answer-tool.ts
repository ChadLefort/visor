import { setTimeout as delay } from 'node:timers/promises';

import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, ToolExecutionApi } from '@earendil-works/pi-durable';
import { bool, obj, opt, str } from '@earendil-works/pi-schema';
import { turnFinished } from '@visor/shared/chats/turn';
import { MCP_CALL_MINUTES } from '@visor/shared/tools/agent-mcp';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { requirePersonal } from '~/server/chats/capabilities';
import { textOutput } from '~/server/tools/text-output';
import { readOwnedItem } from '~/server/workflow/documents';

import type { ChatTurnReader, IdleChatWait } from './read-turn';
import { RemoteChatsDoc } from './remote-chats';
import { reportOf } from './report-text';
import type { ChatTurn } from './turn';

const WAIT_MINUTES = MCP_CALL_MINUTES - 1;

const POLL_MS = 3000;

export type AnswerOptions = {
  find: (chat: string, context: Context) => Promise<boolean>;
  readTurn: ChatTurnReader;
  waitForIdle: IdleChatWait;
};

const unknownChat = async (
  key: string,
  { api, owner }: { api: ToolExecutionApi; owner: ConversationId },
  context: Context,
) => {
  const remote = await api.snapshot(RemoteChatsDoc, owner, context);
  const there = remote?.chats.find((chat) => chat.key === key);

  return there
    ? `That chat is on ${there.name}. Its answer comes to this conversation in Visor as a report, where the owner can read it.`
    : `There's no chat ${key}. Its key is in the result that started it, like chat-…`;
};

const answerOf = (turn: ChatTurn) => {
  const report = reportOf({ ...turn, asks: [] });

  if (!turn.failed) return textOutput(report);

  throw new Error(
    turn.note
      ? report
      : [
          'Its last turn failed, so it has no answer.',
          turn.failure,
          'The owner can try again in Visor.',
        ]
          .filter(Boolean)
          .join(' '),
  );
};

const answerTool = ({ find, readTurn, waitForIdle }: AnswerOptions) =>
  defineTool({
    ...toolRegistration('chat_answer'),
    description: `Read what another Visor chat answered: one you started with hand_off, a cron's run, or one search_chats found. Waits for it to finish, up to ${WAIT_MINUTES} minutes, then gives its latest answer, or what it needs from the owner. When it's still working by then, call this again to go on waiting.`,
    parameters: obj({
      chat: str({ minLength: 1, maxLength: 200, description: "The chat's key." }),
      wait: opt(
        bool({ description: 'False to hear where it is now instead of waiting for it to finish.' }),
      ),
    }),
    replay: 'safe',
    execute: async ({ chat, wait = true }, api, context) => {
      await requirePersonal(api, api.conversationId, 'Reading other chats', context);

      const { owner, item } = await readOwnedItem(api, api.conversationId, context);

      if (item?.key === chat) throw new Error("That's this conversation.");

      if (!(await find(chat, context))) {
        throw new Error(await unknownChat(chat, { api, owner }, context));
      }

      const until = Date.now() + (wait ? WAIT_MINUTES * 60_000 : 0);

      for (;;) {
        const turn = await readTurn(chat);

        if (turn.note || turnFinished(turn)) return answerOf(turn);

        if (turn.status !== 'running' && !turn.messages.length) {
          return textOutput(`Nothing was asked in ${chat}, so it has no answer.`);
        }

        const left = until - Date.now();

        if (left <= 0) return textOutput(`${chat} is still working.`);

        if (await waitForIdle(chat, left, context)) {
          await delay(Math.min(POLL_MS, left), undefined, { signal: context.abortSignal });
        }
      }
    },
  });

export const createChatAnswerExtension = (options: AnswerOptions) =>
  defineExtension({ name: 'durable.chat-answer', tools: [answerTool(options)] });
