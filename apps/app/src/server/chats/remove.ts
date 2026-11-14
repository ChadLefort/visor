import { rm } from 'node:fs/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { Message } from '@visor/shared/types';

import { generatedImagesFolder } from '@/server/images/folder';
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

/** Removes a chat or task's conversation, with the files its messages carried and the images it made. */
export const createChatRemoval =
  ({ config, harness, engine, uploads, stopBrowser }: ChatRemovalOptions) =>
  async (key: string) => {
    const conversation = await engine
      .conversationFor(key)
      .catch(
        () => /* A removed conversation can still have browser resources to clean up. */ undefined,
      );

    const messages = conversation
      ? await harness
          .commit(async (tx) => {
            const found: Message[] = [];
            let cursor: Parameters<Tx['scanEntries']>[2];

            // Every entry, not just the latest page, so uploads further back go too.
            do {
              const page = await tx.scanEntries(
                { conversationId: conversation.id, order: 'ascending' },
                500,
                cursor,
              );

              found.push(...snapshotMessages(page.items));
              cursor = page.next;
            } while (cursor);

            return found;
          }, context)
          .catch(() => {
            logger.warning('Chat removal could not read attachments for cleanup.');

            return [];
          })
      : [];

    await stopBrowser(key).catch(() => {
      logger.warning('Chat removal could not stop its browser.');
    });
    await engine.remove(key);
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
  };
