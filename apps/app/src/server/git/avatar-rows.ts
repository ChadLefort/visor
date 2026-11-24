import { inArray } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { gitAvatars } from '@/server/database/schema';

/** How long what GitHub said about an email, and a picture it served, are kept. */
export const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

/** What GitHub said about one author email, by the email's hash: a picture's key, or none. */
export type AvatarRow = { emailHash: string; key: string | null; checkedAt: Date };

export type AvatarRows = {
  read: (emailHashes: readonly string[]) => Promise<AvatarRow[]>;
  write: (row: AvatarRow) => Promise<void>;
};

/** The author emails GitHub has been asked about, kept in the database. */
export const createAvatarRows = ({
  db,
  access,
}: Pick<OwnedStore, 'db' | 'access'>): AvatarRows => ({
  read: (emailHashes) =>
    emailHashes.length
      ? access.run(() =>
          db
            .select()
            .from(gitAvatars)
            .where(inArray(gitAvatars.emailHash, [...emailHashes]))
            .all(),
        )
      : Promise.resolve([]),
  write: (row) =>
    access.run(() => {
      db.insert(gitAvatars)
        .values(row)
        .onConflictDoUpdate({
          target: gitAvatars.emailHash,
          set: { key: row.key, checkedAt: row.checkedAt },
        })
        .run();
    }),
});

/** The same rows for tests and the demo, gone when the process ends. */
export const createMemoryAvatarRows = (initial: readonly AvatarRow[] = []): AvatarRows => {
  const rows = new Map(initial.map((row) => [row.emailHash, row]));

  return {
    read: async (emailHashes) => emailHashes.flatMap((hash) => rows.get(hash) ?? []),
    write: async (row) => {
      rows.set(row.emailHash, row);
    },
  };
};
