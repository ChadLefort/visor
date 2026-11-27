import { PASSWORD_LENGTH, PasswordSchema } from '@visor/shared/auth';
import { hashPassword } from 'better-auth/crypto';

import { openOwnedStore } from '@/server/database/owned-store';
import { reportCommandFailure } from '@/server/logging/logging';
import { resolveDatabase } from '@/server/runtime/config';

import { readOwnerRow } from '../owner-store';
import { storePasswordHash } from './password-hash';
import { passwordPrompt } from './password-prompt';

export const resetOwnerPassword = async (database: string, password: string) => {
  const parsed = PasswordSchema.safeParse(password);

  if (!parsed.success)
    throw new Error(`Use a password of ${PASSWORD_LENGTH}.`, { cause: parsed.error });

  const store = await openOwnedStore({ database });

  try {
    const principal = readOwnerRow(store);

    if (!principal) throw new Error('No owner is configured.');

    const hash = await hashPassword(password);

    await store.assertOwner();
    storePasswordHash(store, principal.id, hash);
  } finally {
    await store.close();
  }
};

const main = async () => {
  if (process.argv.length > 2) throw new Error('Password reset takes no arguments.');

  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('A local TTY is required.');

  const password = await passwordPrompt(`New password (${PASSWORD_LENGTH}; not echoed): `);
  const confirmation = await passwordPrompt('Confirm password: ');

  if (password !== confirmation) throw new Error('Passwords do not match.');

  const database = resolveDatabase(process.env.VISOR_DATABASE);

  await resetOwnerPassword(database, password);
  console.log('Password reset. Other signed-in sessions have been signed out.');
};

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    await reportCommandFailure(
      'password-reset',
      'Password reset failed. Check the password, private profile permissions, and that the Visor backend is stopped.',
      error,
    );
  }
}
