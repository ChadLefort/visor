import { rm } from 'node:fs/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { RemovableRuns, RemoveConversation } from '@visor/shared/chats';
import { WorkflowControlError } from '@visor/shared/responses';
import type { Message } from '@visor/shared/types';

import { generatedImagesFolder } from '~/server/images/folder';
import { SplitDoc, type StoredRun } from '~/server/orchestration/documents';
import type { Config } from '~/server/runtime/config';
import { snapshotMessages } from '~/server/runtime/snapshot/snapshot-messages';
import { removeMessageUploads, type Uploads } from '~/server/uploads/uploads';
import { ItemDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

const logger = getLogger(['visor', 'chats', 'remove']);

const context = BACKGROUND_CONTEXT;

type ChatRemovalOptions = {
  config: Config;
  harness: Harness;
  engine: Engine;
  uploads: Uploads;
  /** Closes the chat's browser pane and context first. */
  stopBrowser: (key: string) => Promise<void>;
  /** Closes the chat's Antigravity server, which stays up between its messages. */
  stopAgent: (conversation: string) => Promise<void>;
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

type RemovalOptions = Pick<ChatRemovalOptions, 'harness' | 'engine'>;

// Whether a run here is still a conversation outside the archive.
const listed = async ({ harness, engine }: RemovalOptions, key: string) => {
  const conversation = await engine.conversationFor(key).catch(() => undefined);

  const item = conversation && (await harness.snapshot(ItemDoc, conversation.id, context))?.item;

  return Boolean(item && !item.archivedAt);
};

// Every run of its split, a move's new run included, bar a run here that's gone or archived.
const runsToRemove = async (options: RemovalOptions, id: ConversationId) => {
  const runs = ((await options.harness.snapshot(SplitDoc, id, context))?.runs ?? []).flatMap(
    (run) => (run.move?.next && !run.move.done ? [run, run.move.next] : [run]),
  );

  const kept = await Promise.all(
    runs.map(async (run) => (run.instance || (await listed(options, run.key)) ? [run] : [])),
  );

  return kept.flat();
};

/** The runs Remove would take with a conversation, which its dialog names. */
export const createRemovableRuns =
  (late: { harness: () => Harness; engine: () => Engine }) =>
  async (key: string): Promise<RemovableRuns> => {
    const options = { harness: late.harness(), engine: late.engine() };
    const conversation = await options.engine.conversationFor(key);

    return {
      runs: (await runsToRemove(options, conversation.id)).map((run) => ({
        key: run.key,
        title: run.title,
        live: run.state === 'working' || run.state === 'waiting',
        ...(run.instance ? { instance: run.instance.name } : {}),
      })),
    };
  };

const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((key) => b.includes(key));

// Only runs that go need to be the ones the owner saw; left behind, they're only released.
const refuseChangedRuns = (seen: readonly string[] | undefined, going: readonly StoredRun[]) => {
  if (
    seen &&
    !sameKeys(
      seen,
      going.map((run) => run.key),
    )
  )
    throw new WorkflowControlError(
      'stale',
      'Its runs changed since you looked. Look again, then press Remove.',
    );
};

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
  stopAgent,
}: ChatRemovalOptions) => {
  const removeChat = async (key: string, { runs = false, seen }: RemoveConversation = {}) => {
    const conversation = await engine
      .conversationFor(key)
      .catch(
        () => /* A removed conversation can still have browser resources to clean up. */ undefined,
      );

    const messages = conversation ? await messagesOf(harness, conversation.id) : [];

    const going =
      runs && conversation ? await runsToRemove({ harness, engine }, conversation.id) : [];

    if (runs) refuseChangedRuns(seen, going);

    await stopBrowser(key).catch(() => {
      logger.warning('Chat removal could not stop its browser.');
    });

    const stayed = await engine.remove(key, runs);

    if (conversation) await stopAgent(String(conversation.id));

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

    // Released by now, each run here goes as its own Remove would take it.
    for (const run of going.filter((each) => !each.instance))
      await removeChat(run.key).catch(() => {
        logger.warning('Chat removal could not remove one of its runs.');
        stayed.push(`${run.title} couldn't be removed, so it stays here.`);
      });

    return stayed;
  };

  return removeChat;
};

export type ChatRemoval = ReturnType<typeof createChatRemoval>;
