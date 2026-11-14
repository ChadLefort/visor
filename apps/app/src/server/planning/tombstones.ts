import { type ConversationId, defineDoc, type Tx } from '@earendil-works/pi-durable';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

/**
 * When each deleted to-do and event went, by id, so a linked instance's older copy can't bring one
 * back. Kept whether or not the group syncs, since a switch turned on later still needs them.
 */
export const TombstonesDoc = defineDoc<{
  todos: Record<string, string>;
  events: Record<string, string>;
}>({
  kind: 'durable.planning-tombstones',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ todos: {}, events: {} }),
});

/**
 * When a change to a to-do or event happens, for sync: now, or just after the version it replaces
 * when that's stamped later, as one from a linked instance whose clock runs fast can be. Newest
 * wins, so a change stamped earlier than what it replaced would be undone by the next trade.
 */
export const changedAt = (now: string, previous: string) => {
  const after = Date.parse(previous) + 1;

  return Number.isFinite(after) && after > Date.parse(now) ? new Date(after).toISOString() : now;
};

/** Records a deletion inside the commit that deletes it. */
export const bury = async (
  tx: Tx,
  root: ConversationId,
  kind: 'todos' | 'events',
  id: string,
  at: string,
) => {
  (await tx.doc(TombstonesDoc, root))[kind][id] = at;
};
