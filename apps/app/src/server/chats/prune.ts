import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { isChat, isGeneralChat, isSettledChat } from '@visor/shared/chats/ticket';
import type { SettingsValues } from '@visor/shared/settings/settings';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { readActiveSnoozes } from '~/server/notices/cleared';
import { readPinnedKeys } from '~/server/pins/pins';
import { uncommittedChanges } from '~/server/repositories/worktrees';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { abortTask } from '~/server/runtime/harness';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import type { ChatTurn } from './turn';
import { pendingQuestion } from './turn-end';

const logger = getLogger(['visor', 'chats', 'prune']);

const DAY_MS = 86_400_000;
const CHECK_EVERY_MS = 3_600_000;

export type ChatPruneDependencies = FeatureContext & {
  readSettings: () => Promise<SettingsValues>;
  readTurn: (chat: string) => Promise<ChatTurn>;
  remove: (chat: string) => Promise<void>;
  retained: () => Promise<ReadonlySet<string>>;
  trimScreenshots: (before: number) => Promise<void>;
};

const readKept = async (dependencies: ChatPruneDependencies, now: number) => {
  const [pinned, snoozed, linked] = await Promise.all([
    readPinnedKeys(dependencies),
    readActiveSnoozes(dependencies, now),
    dependencies.retained(),
  ]);

  return (chat: StoredItem) =>
    pinned.has(chat.key) ||
    linked.has(chat.key) ||
    snoozed({ ...chat, conversationId: String(chat.conversationId) });
};

const removeUnchanged = async (
  dependencies: ChatPruneDependencies,
  candidates: StoredItem[],
  now: number,
  unchanged: (chat: StoredItem) => Promise<boolean>,
) => {
  const kept = await readKept(dependencies, now);

  for (const chat of candidates) {
    if (kept(chat) || !(await unchanged(chat))) continue;

    await dependencies.remove(chat.key).catch(() => {
      logger.warning('Pruning could not remove chat {key}.', { key: chat.key });
    });
  }
};

const expiredBy = (settings: SettingsValues, now: number) => (chat: StoredItem) => {
  const days = isGeneralChat(chat)
    ? settings.botChatRetentionDays
    : settings.projectChatRetentionDays;

  return days > 0 && now - Date.parse(chat.updatedAt) >= days * DAY_MS;
};

const chatChecks = (
  { harness, readTurn, context }: ChatPruneDependencies,
  board: Record<string, ConversationId>,
) => ({
  item: async (key: string) => {
    const id = board[key];

    return id ? (await harness().snapshot(ItemDoc, id, context))?.item : undefined;
  },
  settled: async (key: string) => {
    const turn = await readTurn(key).catch(
      () => /* A chat whose state is unknown must not be pruned. */ undefined,
    );

    return Boolean(turn && isSettledChat(turn) && !pendingQuestion(turn.messages) && !turn.waits);
  },
});

const pruneChats = async (dependencies: ChatPruneDependencies, now: number) => {
  const { harness, root, context } = dependencies;
  const settings = await dependencies.readSettings();
  const expired = expiredBy(settings, now);
  const board = (await harness().snapshot(BoardDoc, root().id, context))?.tickets ?? {};
  const kept = await readKept(dependencies, now);
  const { item, settled } = chatChecks(dependencies, board);
  const candidates: StoredItem[] = [];

  for (const key of Object.keys(board)) {
    const chat = await item(key);

    if (
      !chat ||
      !isChat(chat) ||
      chat.remoteWaiting ||
      // One another instance started is kept: its conversation there can't be looked up here.
      (chat.runOf && (chat.runOf.instance || board[chat.runOf.key])) ||
      kept(chat) ||
      !expired(chat) ||
      !(await settled(key))
    ) {
      continue;
    }

    if (!chat.workspace || !(await uncommittedChanges(chat.workspace))) candidates.push(chat);
  }

  const unchanged = async (chat: StoredItem) => {
    const now = await item(chat.key);

    return now?.updatedAt === chat.updatedAt && !now.remoteWaiting && (await settled(chat.key));
  };

  if (candidates.length) await removeUnchanged(dependencies, candidates, now, unchanged);

  if (settings.screenshotRetentionDays > 0) {
    await dependencies.trimScreenshots(now - settings.screenshotRetentionDays * DAY_MS);
  }
};

export const ChatPrunerDoc = defineDoc<{ task?: string }>({
  kind: 'durable.chat-pruner',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

export const createChatPruner = (dependencies: ChatPruneDependencies) =>
  defineTask<Record<string, never>, { phase: 'prune'; at: number }, string>({
    name: 'durable.chat-prune',
    version: 1,
    initial: () => ({ phase: 'prune', at: Date.now() }),
    phases: {
      prune: async (task, runtime, context) => {
        const { checkpoint } = task.state;

        if (checkpoint.at > runtime.now()) {
          return runtime.sleepUntil(checkpoint.at, checkpoint, context);
        }

        await pruneChats(dependencies, runtime.now()).catch((error: unknown) => {
          if (context.abortSignal?.aborted) throw error;

          logger.error('The chat prune pass failed; it tries again in an hour: {error}', {
            error,
          });
        });

        const at = runtime.now() + CHECK_EVERY_MS;

        await runtime.sleepUntil(at, { phase: 'prune', at }, context);
      },
    },
    abort: abortTask,
  });

export type ChatPruner = ReturnType<typeof createChatPruner>;
