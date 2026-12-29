import { setImmediate as nextTurn } from 'node:timers/promises';

import type { ConversationId } from '@earendil-works/pi-durable';

import type { OwnedStore } from '~/server/database/owned-store';
import { ItemDoc } from '~/server/workflow/documents';

export type RemovedHistory = {
  deleteMessages: (chat: ConversationId) => Promise<void>;
  sweep: (listed: readonly ConversationId[]) => Promise<void>;
  shrink: () => Promise<void>;
};

const SHRINK_AT_FREE = 0.25;

const FAMILY = `WITH RECURSIVE family(id) AS (
  SELECT ?1
  UNION
  SELECT child.id FROM family JOIN conversations AS child ON child.owner_conversation_id = family.id
)`;

const IN_FAMILY = 'conversation_id IN (SELECT value FROM json_each(?1))';

const ENTRIES = { table: 'entries', where: IN_FAMILY };

const EVERYTHING = [
  ENTRIES,
  {
    table: 'documents',
    where: `(scope_kind = 'conversation' AND owner_id IN (SELECT value FROM json_each(?1)))
      OR (scope_kind = 'task' AND owner_id IN (SELECT id FROM tasks WHERE ${IN_FAMILY}))`,
  },
  { table: 'submissions', where: IN_FAMILY },
  { table: 'tasks', where: IN_FAMILY },
  { table: 'conversations', where: 'id IN (SELECT value FROM json_each(?1))' },
];

// oxlint-disable-next-line visor/comments -- what Pi Durable can't do, and what it does when a row is missing
/**
 * Deletes what removed chats leave in Pi Durable's tables, which has no call for it. Its session
 * fails for every chat when it writes a document whose row is gone, so while chats can run only
 * entries go, which it never writes twice. `sweep` deletes the rest, and has to run before
 * `harness.resume()`.
 */
export const createRemovedHistory = ({
  connection,
  access,
}: Pick<OwnedStore, 'connection' | 'access'>): RemovedHistory => {
  const familyOf = (chat: number) =>
    JSON.stringify(
      connection
        .query<{ id: number }, [number]>(`${FAMILY} SELECT id FROM family`)
        .all(chat)
        .map(({ id }) => id),
    );

  const deleteRows = connection.transaction((family: string, from: typeof EVERYTHING) => {
    for (const { table, where } of from) {
      const rows = `SELECT id FROM ${table} WHERE ${where}`;

      connection.query(`DELETE FROM record_ids WHERE id IN (${rows})`).run(family);

      if (table === 'documents') {
        connection
          .query(`DELETE FROM document_revisions WHERE document_id IN (${rows})`)
          .run(family);
      }

      connection.query(`DELETE FROM ${table} WHERE ${where}`).run(family);
    }
  });

  const working = (family: string) =>
    connection
      .query(`SELECT 1 FROM tasks WHERE ${IN_FAMILY} AND status <> 'terminal' LIMIT 1`)
      .get(family) !== null;

  const removedChats = (listed: readonly ConversationId[]) =>
    connection
      .query<{ id: number }, [string, string]>(
        `SELECT DISTINCT owner_id AS id FROM documents
          WHERE kind = ?1 AND scope_kind = 'conversation'
          AND owner_id NOT IN (SELECT value FROM json_each(?2))`,
      )
      .all(ItemDoc.definition.kind, JSON.stringify(listed));

  const pragma = (name: 'freelist_count' | 'page_count') =>
    connection.query<Record<string, number>, []>(`PRAGMA ${name}`).get()?.[name] ?? 0;

  const shrink = () => {
    if (pragma('freelist_count') < pragma('page_count') * SHRINK_AT_FREE) return;

    connection.run('VACUUM');
    connection.run('PRAGMA wal_checkpoint(TRUNCATE)');
  };

  return {
    deleteMessages: (chat) => access.run(() => deleteRows(familyOf(chat), [ENTRIES])),
    sweep: async (listed) => {
      for (const { id } of await access.run(() => removedChats(listed))) {
        await access.run(() => {
          const family = familyOf(id);

          if (!working(family)) deleteRows(family, EVERYTHING);
        });

        // oxlint-disable-next-line visor/comments -- proper-lockfile refreshes the profile lock on a timer, and SQLite work here blocks timers
        // The profile lock goes stale unless its timer runs between chats.
        await nextTurn();
      }
    },
    shrink: () => access.run(shrink),
  };
};
