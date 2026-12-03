import { mkdir } from 'node:fs/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, Harness } from '@earendil-works/pi-durable';
import { AgentDoc, configure, defineDoc } from '@earendil-works/pi-durable';
import { isGeneralChat } from '@visor/shared/types';

import { ChatPrunerDoc } from '~/server/chats/prune';
import type { ChatPruner } from '~/server/chats/prune';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { ensureTask } from '~/server/runtime/harness';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

const context = BACKGROUND_CONTEXT;

const ChatDirectoryDoc = defineDoc<{ folder?: string }>({
  kind: 'durable.chat-folder',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

// oxlint-disable-next-line visor/comments
// A profile copied from another computer, like the Mac's onto Tower, brings general chats that
// still work in that computer's chats directory. They move to this one's.
export const relinkGeneralChats = async (
  harness: Harness,
  root: Conversation,
  chatDirectory: string,
) => {
  if ((await harness.snapshot(ChatDirectoryDoc, root.id, context))?.folder === chatDirectory) {
    return;
  }

  const ids = Object.values((await harness.snapshot(BoardDoc, root.id, context))?.tickets ?? {});
  const moved: ConversationId[] = [];

  for (const id of ids) {
    // Each snapshot is its own transaction on the one SQLite connection, so reads can't overlap.
    const item = (await harness.snapshot(ItemDoc, id, context))?.item;
    const cwd = (await harness.snapshot(AgentDoc, id, context))?.cwd;

    if (item && isGeneralChat(item) && cwd !== chatDirectory) moved.push(id);
  }

  if (moved.length) await mkdir(chatDirectory, { recursive: true, mode: 0o700 });

  await root.commit(async (tx) => {
    for (const id of moved) await configure(tx, id, { cwd: chatDirectory });

    (await tx.doc(ChatDirectoryDoc, root.id)).folder = chatDirectory;
  }, context);
};

// One pruner per profile, started once and kept by Pi Durable from then on.
export const ensureChatPruner = async (
  harness: Harness,
  root: Conversation,
  pruner: ChatPruner,
) => {
  const stored = (await harness.snapshot(ChatPrunerDoc, root.id, context))?.task;

  await root.commit(async (tx) => {
    const started = await ensureTask(tx, stored, pruner, {});

    if (started) (await tx.doc(ChatPrunerDoc, root.id)).task = started;
  }, context);
};
