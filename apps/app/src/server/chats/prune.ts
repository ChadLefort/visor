import { stat } from 'node:fs/promises';

import { type ConversationId, defineDoc, defineTask, type Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { isMissing } from '@visor/shared/fs-errors';
import type { SettingsValues } from '@visor/shared/settings';
import { isChat, isGeneralChat, isSettledChat } from '@visor/shared/types';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { readCardChats } from '@/server/local-tasks/read';
import { readActiveSnoozes } from '@/server/notices/cleared';
import { readPinnedKeys } from '@/server/pins/pins';
import { captureGit } from '@/server/processes/git';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { abortTask } from '@/server/runtime/harness';
import { BoardDoc, ItemDoc, type StoredItem } from '@/server/workflow/documents';

import { type ChatTurn, pendingQuestion } from './turn';

const logger = getLogger(['visor', 'chats', 'prune']);

const DAY_MS = 86_400_000;
const CHECK_EVERY_MS = 3_600_000;

export type ChatPruneDependencies = FeatureContext & {
  readSettings: () => Promise<SettingsValues>;
  readTurn: (chat: string) => Promise<ChatTurn>;
  remove: (chat: string) => Promise<void>;
  uncommitted?: (folder: string) => Promise<boolean>;
  /** Chats a to-do, event or schedule links to, which stay with it. */
  retained?: () => Promise<ReadonlySet<string>>;
};

const gone = (folder: string) =>
  stat(folder).then(
    () => false,
    (error: unknown) => isMissing(error),
  );

const uncommittedChanges = async (folder: string) => {
  // A worktree that's gone has nothing left to lose.
  if (await gone(folder)) return false;

  const { code, stdout } = await captureGit(['-C', folder, 'status', '--porcelain'], {
    stderr: 'ignore',
  });

  // Git that can't say counts as uncommitted work, so the chat stays.
  return code !== 0 || stdout.trim().length > 0;
};

// What keeps a chat however old it is, as each owner says: pinned, on a Board card, snoozed, or
// linked from a to-do, event or cron. None of them touches its timestamp.
const readKept = async (dependencies: ChatPruneDependencies, now: number) => {
  const [pinned, onCards, snoozed, linked] = await Promise.all([
    readPinnedKeys(dependencies),
    readCardChats(dependencies),
    readActiveSnoozes(dependencies, now),
    dependencies.retained?.(),
  ]);

  return (chat: StoredItem) =>
    pinned.has(chat.key) ||
    onCards.has(chat.key) ||
    Boolean(linked?.has(chat.key)) ||
    snoozed({ ...chat, conversationId: String(chat.conversationId) });
};

// Removes the expired chats that nothing kept or touched while the pass ran.
const removeUnchanged = async (
  dependencies: ChatPruneDependencies,
  candidates: StoredItem[],
  now: number,
  unchanged: (chat: StoredItem) => Promise<boolean>,
) => {
  // Read once more, in case one was linked, snoozed or pinned meanwhile.
  const kept = await readKept(dependencies, now);
  const removed: string[] = [];

  for (const chat of candidates) {
    if (kept(chat) || !(await unchanged(chat))) continue;

    // One chat that won't go doesn't hold back the rest.
    await dependencies.remove(chat.key).then(
      () => removed.push(chat.key),
      () => logger.warning('Pruning could not remove chat {key}.', { key: chat.key }),
    );
  }

  return removed;
};

const expiredBy = (settings: SettingsValues, now: number) => (chat: StoredItem) => {
  const days = isGeneralChat(chat)
    ? settings.botChatRetentionDays
    : settings.projectChatRetentionDays;

  return days > 0 && now - Date.parse(chat.updatedAt) >= days * DAY_MS;
};

// A chat's item, and whether its turn is done for now.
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

    return Boolean(turn && isSettledChat(turn) && !pendingQuestion(turn.messages));
  },
});

/**
 * Removes chats whose last message is older than Settings keeps them: chats without a project, like
 * cron runs and Discord DMs, after a couple of days, and project chats after a month by default.
 * A chat that's pinned, running, blocked, waiting on an answer here or on another instance, or in a
 * worktree with uncommitted changes stays. Tickets and Kanban tasks are never removed here.
 */
export const pruneChats = async (dependencies: ChatPruneDependencies, now = Date.now()) => {
  const { harness, root, context } = dependencies;
  const expired = expiredBy(await dependencies.readSettings(), now);
  const uncommitted = dependencies.uncommitted ?? uncommittedChanges;
  const board = (await harness().snapshot(BoardDoc, root().id, context))?.tickets ?? {};
  const kept = await readKept(dependencies, now);
  const { item, settled } = chatChecks(dependencies, board);
  const candidates: StoredItem[] = [];

  for (const key of Object.keys(board)) {
    const chat = await item(key);

    // One whose chat on another instance waits on the owner keeps that question in Needs you, and a
    // run stays while the conversation that started it does.
    if (
      !chat ||
      !isChat(chat) ||
      chat.remoteWaiting ||
      // One another instance started is kept: its conversation there can't be looked up here.
      (chat.runOf && (chat.runOf.instance || board[chat.runOf.key])) ||
      kept(chat) ||
      !expired(chat) ||
      !(await settled(key))
    )
      continue;

    if (!chat.workspace || !(await uncommitted(chat.workspace))) candidates.push(chat);
  }

  // Checked again just before, since a message may have come in meanwhile, like a Discord DM.
  const unchanged = async (chat: StoredItem) => {
    const now = await item(chat.key);

    return now?.updatedAt === chat.updatedAt && !now.remoteWaiting && (await settled(chat.key));
  };

  return candidates.length ? removeUnchanged(dependencies, candidates, now, unchanged) : [];
};

/** The profile's one chat pruner task, on the root conversation. */
export const ChatPrunerDoc = defineDoc<{ task?: string }>({
  kind: 'durable.chat-pruner',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

/** Moves the pruner's task out of the board, where older profiles kept it. */
export const movePrunerTask = async (tx: Tx, root: ConversationId) => {
  const board = await tx.doc(BoardDoc, root);

  if (board.pruner === undefined) return;

  (await tx.doc(ChatPrunerDoc, root)).task = board.pruner;
  delete board.pruner;
};

// Wakes every hour and prunes; a restart picks the schedule back up.
export const createChatPruner = (dependencies: ChatPruneDependencies) =>
  defineTask<Record<string, never>, { phase: 'prune'; at: number }, string>({
    name: 'durable.chat-prune',
    version: 1,
    initial: () => ({ phase: 'prune', at: Date.now() }),
    phases: {
      prune: async (task, runtime, context) => {
        const { checkpoint } = task.state;

        if (checkpoint.at > runtime.now())
          return runtime.sleepUntil(checkpoint.at, checkpoint, context);

        // A failed pass tries again next time; pruning never interrupts the app.
        await pruneChats(dependencies, runtime.now()).catch((error: unknown) => {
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
