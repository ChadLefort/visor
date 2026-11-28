import { randomUUID } from 'node:crypto';

import { and, eq, like, lte } from 'drizzle-orm';

import type { OwnedStore } from '~/server/database/owned-store';
import { verification } from '~/server/database/schema';

import { hashKey } from './key-hash';

// An authenticator code verifies one 30 second step either side of its own.
const CODE_LIFETIME_MS = 90_000;

const usedCode = (ownerId: string, code: string) => `totp-used-${hashKey(`${ownerId}:${code}`)}`;

/** Whether this authenticator code already verified once while it could still verify again. */
export const codeWasUsed = (store: Pick<OwnedStore, 'db'>, ownerId: string, code: string) => {
  const used = store.db
    .select({ expiresAt: verification.expiresAt })
    .from(verification)
    .where(eq(verification.identifier, usedCode(ownerId, code)))
    .get();

  return Boolean(used && used.expiresAt.getTime() > Date.now());
};

export const rememberUsedCode = (store: Pick<OwnedStore, 'db'>, ownerId: string, code: string) => {
  const now = new Date();

  store.db
    .delete(verification)
    .where(and(like(verification.identifier, 'totp-used-%'), lte(verification.expiresAt, now)))
    .run();
  store.db
    .insert(verification)
    .values({
      id: randomUUID(),
      identifier: usedCode(ownerId, code),
      value: ownerId,
      expiresAt: new Date(now.getTime() + CODE_LIFETIME_MS),
      createdAt: now,
      updatedAt: now,
    })
    .run();
};
