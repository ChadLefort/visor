import { inArray } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { gitAvatars } from '@/server/database/schema';

export const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

// A signed-out gh or a rate limit holds lookups back this long, so GitHub isn't asked again with each page.
export const RETRY_MS = 10 * 60 * 1000;

export type AvatarRow = { emailHash: string; key: string | null; checkedAt: Date };

export type AvatarRows = {
  read: (emailHashes: readonly string[]) => Promise<AvatarRow[]>;
  write: (row: AvatarRow) => Promise<void>;
};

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

export const createMemoryAvatarRows = (initial: readonly AvatarRow[] = []): AvatarRows => {
  const rows = new Map(initial.map((row) => [row.emailHash, row]));

  return {
    read: async (emailHashes) => emailHashes.flatMap((hash) => rows.get(hash) ?? []),
    write: async (row) => {
      rows.set(row.emailHash, row);
    },
  };
};
