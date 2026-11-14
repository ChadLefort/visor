import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/types';

import { BoardDoc, ItemDoc, type StoredItem } from '@/server/workflow/documents';

const context = BACKGROUND_CONTEXT;

/** What a conversation on the board is, when it started and the folders it works in. */
export type BoardItem = Pick<
  Ticket,
  'key' | 'kind' | 'createdAt' | 'workspace' | 'repository' | 'branch'
>;

// A chat started in a repository goes by that repository, as its ticket does.
const boardItem = (item: StoredItem): BoardItem => {
  const repository = item.sourceRepo || item.repository;

  return {
    key: item.key,
    kind: item.kind,
    createdAt: item.createdAt,
    ...(item.workspace ? { workspace: item.workspace } : {}),
    ...(repository ? { repository } : {}),
    ...(item.branch ? { branch: item.branch } : {}),
  };
};

/**
 * Every conversation on the board, archived or not, from its item alone. It reads no runs or
 * transcript, so it costs the same however much each conversation has done. It reads snapshots
 * rather than a commit, so an item the session already holds costs no draft copy and no turn on the
 * line writes wait on. Board entries from before the current item format are skipped.
 */
export const readBoardItems = async (harness: Harness, root: Conversation) => {
  const board = await harness.snapshot(BoardDoc, root.id, context);
  const items: BoardItem[] = [];

  for (const id of Object.values(board?.tickets ?? {})) {
    const item = (await harness.snapshot(ItemDoc, id, context))?.item;

    if (item) items.push(boardItem(item));
  }

  return items;
};
