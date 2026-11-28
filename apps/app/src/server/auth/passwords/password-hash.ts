import { randomUUID } from 'node:crypto';

import { and, eq } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { account } from '@/server/database/schema';

import { endPasswordTrust } from '../local-sessions';

export const readPasswordHash = (store: Pick<OwnedStore, 'db'>, ownerId: string) =>
  store.db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, ownerId), eq(account.providerId, 'credential')))
    .get()?.password ?? undefined;

/**
 * Puts a new password hash on the owner's credential, making one if there's none, and signs out
 * other signed-in sessions and trusted browsers while keeping trusted-local sessions. The caller
 * holds the profile.
 */
export const storePasswordHash = (store: OwnedStore, ownerId: string, hash: string) => {
  const credentials = store.db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, ownerId), eq(account.providerId, 'credential')))
    .all();

  if (credentials.length > 1) throw new Error('Owner credentials are ambiguous.');

  store.db.transaction((tx) => {
    const existing = credentials[0];
    const now = new Date();

    if (existing)
      tx.update(account)
        .set({ password: hash, updatedAt: now })
        .where(eq(account.id, existing.id))
        .run();
    else
      tx.insert(account)
        .values({
          id: randomUUID(),
          accountId: ownerId,
          providerId: 'credential',
          userId: ownerId,
          password: hash,
          createdAt: now,
          updatedAt: now,
        })
        .run();

    endPasswordTrust(store, ownerId);
  });
};
