import { randomUUID } from 'node:crypto';

import { and, eq } from 'drizzle-orm';

import type { OwnedStore } from '~/server/database/owned-store';
import { account, secrets } from '~/server/database/schema';

import { endPasswordTrust } from '../local-sessions';

// When the owner last changed the password, as linked instances compare it. A password set for the
// first time has none.
const CHANGED = 'password-changed';

type Store = Pick<OwnedStore, 'db'>;

export const readPasswordHash = (store: Store, ownerId: string) =>
  store.db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, ownerId), eq(account.providerId, 'credential')))
    .get()?.password ?? undefined;

/** When the owner last changed the password, wherever they changed it. */
export const readPasswordChanged = (store: Store) => {
  const value = store.db.select().from(secrets).where(eq(secrets.name, CHANGED)).get()?.value;

  return value === undefined ? undefined : Number(value);
};

const storeChanged = (store: Store, changed: number | undefined) => {
  if (changed === undefined) {
    store.db.delete(secrets).where(eq(secrets.name, CHANGED)).run();

    return;
  }

  const value = String(changed);

  store.db
    .insert(secrets)
    .values({ name: CHANGED, value })
    .onConflictDoUpdate({ target: secrets.name, set: { value } })
    .run();
};

/**
 * Records a password change the owner made here and signs out other signed-in sessions, trusted
 * browsers and MCP clients, keeping trusted-local sessions and the one making the change.
 */
export const passwordChanged = (store: Store, ownerId: string, currentSessionId?: string) => {
  storeChanged(store, Date.now());
  endPasswordTrust(store, ownerId, currentSessionId);
};

/**
 * Puts a password hash on the owner's credential, making one if there's none, with when the owner
 * last changed it. Only a change signs out what `passwordChanged` does. The caller holds the
 * profile.
 */
export const storePasswordHash = (
  store: OwnedStore,
  ownerId: string,
  hash: string,
  change: { at?: number; signOut?: boolean } = {},
) => {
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

    storeChanged(store, change.at);

    if (change.signOut) endPasswordTrust(store, ownerId);
  });
};
