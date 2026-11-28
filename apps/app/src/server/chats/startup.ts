import { mkdir } from 'node:fs/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
  AgentDoc,
  configure,
  type Conversation,
  type ConversationId,
  defineDoc,
  Harness,
} from '@earendil-works/pi-durable';
import { isGeneralChat } from '@visor/shared/types';

import { type ChatPruner, ChatPrunerDoc } from '~/server/chats/prune';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { ensureTask } from '~/server/runtime/harness';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

const context = BACKGROUND_CONTEXT;

/** The chats folder general chats were last moved into, so a boot in the same one skips the look. */
const ChatFolderDoc = defineDoc<{ folder?: string }>({
  kind: 'durable.chat-folder',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

// A profile copied from another computer, like the Mac's onto Tower, brings general chats that
// still work in that computer's chats folder. They move to this one's.
export const relinkGeneralChats = async (
  harness: Harness,
  root: Conversation,
  chatFolder: string,
) => {
  if ((await harness.snapshot(ChatFolderDoc, root.id, context))?.folder === chatFolder) return;

  const ids = Object.values((await harness.snapshot(BoardDoc, root.id, context))?.tickets ?? {});
  const moved: ConversationId[] = [];

  for (const id of ids) {
    // Each snapshot is its own transaction on the one SQLite connection, so reads can't overlap.
    const item = (await harness.snapshot(ItemDoc, id, context))?.item;
    const cwd = (await harness.snapshot(AgentDoc, id, context))?.cwd;

    if (item && isGeneralChat(item) && cwd !== chatFolder) moved.push(id);
  }

  if (moved.length) await mkdir(chatFolder, { recursive: true, mode: 0o700 });

  await root.commit(async (tx) => {
    for (const id of moved) await configure(tx, id, { cwd: chatFolder });

    (await tx.doc(ChatFolderDoc, root.id)).folder = chatFolder;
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
