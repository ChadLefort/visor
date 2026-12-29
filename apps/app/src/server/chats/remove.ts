import { rm } from 'node:fs/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { RemovableRuns, RemoveConversation } from '@visor/shared/chats/chats';
import type { Message } from '@visor/shared/chats/transcript';
import { RequestError } from '@visor/shared/responses';

import { generatedImagesDirectory } from '~/server/images/directory';
import { SplitDoc } from '~/server/orchestration/documents';
import type { StoredRun } from '~/server/orchestration/documents';
import type { Config } from '~/server/runtime/config';
import { snapshotMessages } from '~/server/runtime/snapshot/snapshot-messages';
import { removeMessageUploads } from '~/server/uploads/uploads';
import type { Uploads } from '~/server/uploads/uploads';
import { ItemDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

import type { RemovedHistory } from './removed-history';

const logger = getLogger(['visor', 'chats', 'remove']);

const context = BACKGROUND_CONTEXT;

type ChatRemovalOptions = {
  config: Config;
  harness: Harness;
  engine: Engine;
  uploads: Uploads;
  stopBrowser: (key: string) => Promise<void>;
  stopAgent: (conversation: string) => Promise<void>;
  keepUsage: (key: string) => Promise<(() => Promise<void>) | undefined>;
  history: RemovedHistory | undefined;
};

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

const listed = async ({ harness, engine }: RemovalOptions, key: string) => {
  const conversation = await engine.conversationFor(key).catch(() => undefined);

  const item = conversation && (await harness.snapshot(ItemDoc, conversation.id, context))?.item;

  return Boolean(item && !item.archivedAt);
};

const runsToRemove = async (options: RemovalOptions, id: ConversationId) => {
  const runs = ((await options.harness.snapshot(SplitDoc, id, context))?.runs ?? []).flatMap(
    (run) => (run.move?.next && !run.move.done ? [run, run.move.next] : [run]),
  );

  const kept = await Promise.all(
    runs.map(async (run) => (run.instance || (await listed(options, run.key)) ? [run] : [])),
  );

  return kept.flat();
};

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

const runsChoice = (runs: RemovableRuns['runs']) => {
  const count = runs.length;

  const titles = runs.map((run) =>
    run.instance ? `${run.title} (on ${run.instance})` : run.title,
  );

  const named = count > 2 ? [...titles.slice(0, 2), `${count - 2} more`] : titles;
  const live = runs.filter((run) => run.live).length;

  const leaves =
    count === 1
      ? `${LIST.format(named)} leaves its list as well. Its files, worktree and branch stay on disk.`
      : `${LIST.format(named)} leave their lists as well. Their files, worktrees and branches stay on disk.`;

  const stops =
    live === 1
      ? '1 run is still working and stops.'
      : live > 1
        ? `${live} runs are still working and stop.`
        : '';

  return {
    label: count === 1 ? 'Remove its run too' : `Remove its ${count} runs too`,
    description: [leaves, stops].filter(Boolean).join(' '),
    off: 'Left off, its runs stay as conversations of their own.',
    ticked: live === 0,
  };
};

export const createRemovableRuns =
  (late: { harness: () => Harness; engine: () => Engine }) =>
  async (key: string): Promise<RemovableRuns> => {
    const options = { harness: late.harness(), engine: late.engine() };
    const conversation = await options.engine.conversationFor(key);

    const runs = (await runsToRemove(options, conversation.id)).map((run) => ({
      key: run.key,
      title: run.title,
      live: run.state === 'working' || run.state === 'waiting',
      ...(run.instance ? { instance: run.instance.name } : {}),
    }));

    return runs.length ? { runs, choice: runsChoice(runs) } : { runs };
  };

const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((key) => b.includes(key));

const refuseChangedRuns = (seen: readonly string[] | undefined, going: readonly StoredRun[]) => {
  if (
    seen &&
    !sameKeys(
      seen,
      going.map((run) => run.key),
    )
  ) {
    throw new RequestError(
      'stale',
      'Its runs changed since you looked. Look again, then press Remove.',
    );
  }
};

const usageNotKept = (): undefined => {
  logger.warning("Chat removal could not keep the chat's spend for Usage.");
};

export const createChatRemoval = ({
  config,
  harness,
  engine,
  uploads,
  stopBrowser,
  stopAgent,
  keepUsage,
  history,
}: ChatRemovalOptions) => {
  const removeChat = async (key: string, { runs = false, seen }: RemoveConversation = {}) => {
    const conversation = await engine.conversationFor(key).catch(() => undefined);

    const messages = conversation ? await messagesOf(harness, conversation.id) : [];

    const going =
      runs && conversation ? await runsToRemove({ harness, engine }, conversation.id) : [];

    if (runs) refuseChangedRuns(seen, going);

    await stopBrowser(key).catch(() => {
      logger.warning('Chat removal could not stop its browser.');
    });

    const saveUsage = await keepUsage(key).catch(usageNotKept);
    const stayed = await engine.remove(key, runs);

    await saveUsage?.().catch(usageNotKept);

    if (conversation) await stopAgent(String(conversation.id));

    await removeMessageUploads(uploads, messages);

    if (conversation) {
      await rm(generatedImagesDirectory(config, String(conversation.id)), {
        recursive: true,
        force: true,
      }).catch(() => {
        logger.warning('Chat removal could not remove generated images.');
      });

      await history?.deleteMessages(conversation.id).catch(() => {
        logger.warning('Chat removal left its messages for the next start to delete.');
      });
    }

    for (const run of going.filter((each) => !each.instance)) {
      await removeChat(run.key).catch(() => {
        logger.warning('Chat removal could not remove one of its runs.');
        stayed.push(`${run.title} couldn't be removed, so it stays here.`);
      });
    }

    return stayed;
  };

  return removeChat;
};

export type ChatRemoval = ReturnType<typeof createChatRemoval>;
