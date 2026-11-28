import { eq } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { mcpClients } from '@/server/database/schema';

export type McpClientRow = typeof mcpClients.$inferSelect;

export type McpClientRows = {
  all: () => Promise<McpClientRow[]>;
  byHash: (tokenHash: string) => Promise<McpClientRow | undefined>;
  /** False when the name is taken. */
  insert: (row: McpClientRow) => Promise<boolean>;
  /** False when no client has the name. */
  remove: (name: string) => Promise<boolean>;
  update: (
    id: string,
    change: Partial<Pick<McpClientRow, 'conversationId' | 'lastUsedAt'>>,
  ) => Promise<void>;
};

export const createMcpClientRows = ({
  db,
  access,
}: Pick<OwnedStore, 'db' | 'access'>): McpClientRows => ({
  all: () => access.run(() => db.select().from(mcpClients).orderBy(mcpClients.createdAt).all()),
  byHash: (tokenHash) =>
    access.run(() => db.select().from(mcpClients).where(eq(mcpClients.tokenHash, tokenHash)).get()),
  insert: (row) =>
    access.run(
      () => db.insert(mcpClients).values(row).onConflictDoNothing().returning().all().length === 1,
    ),
  remove: (name) =>
    access.run(
      () => db.delete(mcpClients).where(eq(mcpClients.name, name)).returning().all().length === 1,
    ),
  update: (id, change) =>
    access.run(() => {
      db.update(mcpClients).set(change).where(eq(mcpClients.id, id)).run();
    }),
});

/** Clients for tests and the demo, gone when the process ends. */
export const createMemoryMcpClientRows = (): McpClientRows => {
  const rows = new Map<string, McpClientRow>();

  return {
    all: async () => [...rows.values()],
    byHash: async (tokenHash) => [...rows.values()].find((row) => row.tokenHash === tokenHash),
    insert: async (row) => {
      if ([...rows.values()].some(({ name }) => name === row.name)) return false;

      rows.set(row.id, row);

      return true;
    },
    remove: async (name) => {
      const found = [...rows.values()].find((row) => row.name === name);

      return found ? rows.delete(found.id) : false;
    },
    update: async (id, change) => {
      const row = rows.get(id);

      if (row) rows.set(id, { ...row, ...change });
    },
  };
};
