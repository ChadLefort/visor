import { PASSWORD_LENGTH, PasswordSchema } from '@visor/shared/auth/auth';
import { RequestError } from '@visor/shared/responses';
import { hashPassword } from 'better-auth/crypto';

import { openOwnedStore } from '~/server/database/owned-store';
import { forgetStoredDevices } from '~/server/push/stored-devices';

import { readOwnerRow } from '../owner-store';
import { storePasswordHash } from './password-hash';

export const resetOwnerPassword = async (database: string, password: string) => {
  if (!PasswordSchema.safeParse(password).success) {
    throw new RequestError('invalid-request', `Password must be ${PASSWORD_LENGTH}.`);
  }

  const store = await openOwnedStore({ database });

  try {
    const principal = readOwnerRow(store);

    if (!principal?.username) throw new Error('No owner is configured.');

    const hash = await hashPassword(password);

    await store.assertOwner();
    storePasswordHash(store, principal.id, hash, { at: Date.now(), signOut: true });
    await forgetStoredDevices(store);

    return principal.username;
  } finally {
    await store.close();
  }
};
