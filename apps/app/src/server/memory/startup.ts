import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
  type AgentChange,
  AgentDoc,
  configure,
  type Conversation,
  type ConversationId,
  type Harness,
} from '@earendil-works/pi-durable';
import { isGeneralChat } from '@visor/shared/types';

import { BoardDoc, ItemDoc } from '@/server/workflow/documents';

import { MemoryDoc } from './documents';

const context = BACKGROUND_CONTEXT;

type Stored = { extensions?: unknown; tools?: unknown };

const removes = (filter: unknown, name: string) =>
  typeof filter === 'object' &&
  filter !== null &&
  'remove' in filter &&
  Array.isArray(filter.remove) &&
  filter.remove.includes(name);

/**
 * Project chats and tickets from before projects had memory were set up without the memory
 * extension and its tool, when both were the bot's alone. Each takes the work scope as it is now,
 * once per profile.
 */
export const giveProjectChatsMemory = async (
  harness: Harness,
  root: Conversation,
  work: Pick<AgentChange, 'extensions' | 'tools'>,
) => {
  if ((await harness.snapshot(MemoryDoc, root.id, context))?.projectChats) return;

  const ids = Object.values((await harness.snapshot(BoardDoc, root.id, context))?.tickets ?? {});
  const without: ConversationId[] = [];

  for (const id of ids) {
    // Each snapshot is its own transaction on the one SQLite connection, so reads can't overlap.
    const item = (await harness.snapshot(ItemDoc, id, context))?.item;
    const agent: Stored | undefined = await harness.snapshot(AgentDoc, id, context);

    if (
      item &&
      !isGeneralChat(item) &&
      (removes(agent?.extensions, 'durable.memory') || removes(agent?.tools, 'memory'))
    )
      without.push(id);
  }

  await root.commit(async (tx) => {
    for (const id of without)
      await configure(tx, id, { extensions: work.extensions, tools: work.tools });

    (await tx.doc(MemoryDoc, root.id)).projectChats = true;
  }, context);
};
