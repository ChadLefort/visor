import { randomBytes } from 'node:crypto';

import { LocalOwnerNameSchema, PASSWORD_LENGTH, PasswordSchema } from '@visor/shared/auth/auth';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { hashPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import { openOwnedStore } from '~/server/database/owned-store';
import type { OwnedStore } from '~/server/database/owned-store';
import { owner, secrets, user } from '~/server/database/schema';
import { createSqliteFacade } from '~/server/database/sqlite-facade';
import { initializeSettings } from '~/server/settings/repository';
import { defaultSettings, parseSettings } from '~/server/settings/settings';

import { createAuthEngine } from './engine';
import { storePasswordHash } from './passwords/password-hash';
import type { OwnerPrincipal } from './principal';

export type OwnerInput = { username: string; name: string; email: string; password: string };

export const readOwnerRow = ({ db }: Pick<OwnedStore, 'db'>) =>
  db
    .select({ id: user.id, username: user.username, name: user.name })
    .from(owner)
    .innerJoin(user, eq(owner.userId, user.id))
    .where(eq(owner.singleton, 1))
    .get();

export const readOwner = (store: Pick<OwnedStore, 'db'>): OwnerPrincipal => {
  const row = readOwnerRow(store);

  if (!row?.id || !row.username || !row.name) {
    throw new Error('No configured owner. Run local owner setup before starting Visor.');
  }

  return { id: row.id, username: row.username, name: row.name };
};

export const readSecret = ({ db }: Pick<OwnedStore, 'db'>) => {
  const row = db.select().from(secrets).where(eq(secrets.name, 'betterAuth')).get();

  if (!row || !/^[A-Za-z0-9_-]{64}$/.test(row.value)) {
    throw new Error('Private Better Auth configuration is missing. Run local owner setup.');
  }

  return row.value;
};

export const bootstrapOwner = async (
  profile: { database: string; origin: string },
  input: OwnerInput,
  initialSettings?: SettingsValues,
): Promise<OwnerPrincipal> => {
  if (
    !z.safeParse(LocalOwnerNameSchema, { username: input.username, name: input.name }).success ||
    !z.safeParse(PasswordSchema, input.password).success ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ||
    input.email.length > 254
  ) {
    throw new Error(`Provide a valid username, name, email, and password (${PASSWORD_LENGTH}).`);
  }

  const validatedSettings = parseSettings(initialSettings ?? defaultSettings());
  const store = await openOwnedStore({ database: profile.database, create: true });

  try {
    if (
      store.db.select().from(user).limit(1).get() ||
      store.db.select().from(owner).limit(1).get()
    ) {
      throw new Error('An owner or existing account already exists. Owner setup is closed.');
    }

    store.db
      .insert(secrets)
      .values({ name: 'betterAuth', value: randomBytes(48).toString('base64url') })
      .onConflictDoNothing()
      .run();

    const auth = createAuthEngine({
      store,
      origin: profile.origin,
      secret: readSecret(store),
      bootstrap: input,
    });

    const hash = await hashPassword(input.password);

    await createSqliteFacade(store.connection, store.access).transaction(async () => {
      const result = await auth.bootstrap();

      store.db.insert(owner).values({ singleton: 1, userId: result.id }).run();
      storePasswordHash(store, result.id, hash);
      await initializeSettings(store, validatedSettings);
    });

    return readOwner(store);
  } finally {
    await store.close();
  }
};
