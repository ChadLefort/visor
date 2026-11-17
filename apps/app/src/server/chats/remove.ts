import { rm } from 'node:fs/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { RemoveConversation } from '@visor/shared/chats';
import type { Message } from '@visor/shared/types';

import { generatedImagesFolder } from '@/server/images/folder';
import { SplitDoc } from '@/server/orchestration/documents';
import type { Config } from '@/server/runtime/config';
import { snapshotMessages } from '@/server/runtime/snapshot/snapshot-messages';
import { removeMessageUploads, type Uploads } from '@/server/uploads/uploads';
import type { Engine } from '@/server/workflow/engine';

const logger = getLogger(['visor', 'chats', 'remove']);

const context = BACKGROUND_CONTEXT;

type ChatRemovalOptions = {
  config: Config;
  harness: Harness;
  engine: Engine;
  uploads: Uploads;
  /** Closes the chat's browser pane and context first. */
  stopBrowser: (key: string) => Promise<void>;
};

// Every message, not just the latest page, so uploads further back go too.
const messagesOf = (harness: Harness, id: ConversationId) =>
  harness
    .commit(async (tx) => {
      const found: Message[] = [];
      let cursor: Parameters<Tx['scanEntries']>[2];

      do {
        const page = await tx.scanEntries({ conversationId: id, order: 'ascending' }, 500, cursor);

        found.push(...snapshotMessages(page.items));
        cursor = page.next;
      } while (cursor);

      return found;
    }, context)
    .catch((): Message[] => {
      logger.warning('Chat removal could not read attachments for cleanup.');

      return [];
    });

// A split's runs here, and one a move is starting here, by their keys.
const runsHere = async (harness: Harness, id: ConversationId) =>
  ((await harness.snapshot(SplitDoc, id, context))?.runs ?? [])
    .flatMap((run) => (run.move?.next && !run.move.done ? [run, run.move.next] : [run]))
    .filter((run) => !run.instance)
    .map((run) => run.key);

/**
 * Removes a chat or task's conversation, with the files its messages carried and the images it
 * made, and with `runs` each run it split into, here and on other instances. Says which runs stayed
 * where they are.
 */
export const createChatRemoval = ({
  config,
  harness,
  engine,
  uploads,
  stopBrowser,
}: ChatRemovalOptions) => {
  const removeChat = async (key: string, { runs = false }: RemoveConversation = {}) => {
    const conversation = await engine
      .conversationFor(key)
      .catch(
        () => /* A removed conversation can still have browser resources to clean up. */ undefined,
      );

    const messages = conversation ? await messagesOf(harness, conversation.id) : [];

    const local = runs && conversation ? await runsHere(harness, conversation.id) : [];

    await stopBrowser(key).catch(() => {
      logger.warning('Chat removal could not stop its browser.');
    });

    const stayed = await engine.remove(key, runs);

    await removeMessageUploads(uploads, messages);

    // The images it generated go too, unless they were copied somewhere that matters.
    if (conversation) {
      await rm(generatedImagesFolder(config, String(conversation.id)), {
        recursive: true,
        force: true,
      }).catch(() => {
        logger.warning('Chat removal could not remove generated images.');
      });
    }

    // Released by now, each run goes as its own Remove would take it.
    for (const run of local)
      await removeChat(run).catch(() => {
        logger.warning('Chat removal could not remove one of its runs.');
      });

    return stayed;
  };

  return removeChat;
};

export type ChatRemoval = ReturnType<typeof createChatRemoval>;
