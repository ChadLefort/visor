import { randomBytes } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';

import { openOwnedStore, type OwnedStore } from '~/server/database/owned-store';
import { createSqliteFacade } from '~/server/database/sqlite-facade';
import { privateFilePath, readPrivateFile } from '~/server/files/private-files';

import {
  type DeviceOptions,
  enrollLocalDevice,
  findBinding,
  parseCredential,
} from '../local-device';
import { disableLocalTrust } from '../local-sessions';
import { readOwnerRow } from '../owner-store';
import { backupPinnedProfile, type ProfileBackup } from './profile-backup';

export type OfflineAuthorization = (action: {
  profile: string;
  backup: string;
}) => Promise<boolean>;

const openBackedUpProfile = async (input: {
  database: string;
  backup: string;
  device: DeviceOptions;
  authorize: OfflineAuthorization;
  signal?: AbortSignal;
}) => {
  if (!isAbsolute(input.database) || !isAbsolute(input.backup))
    throw new Error('Explicit absolute profile and backup paths are required.');

  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('OS filesystem owner is unavailable.');

  const database = await privateFilePath(input.database, uid);
  const destination = resolve(input.backup);

  input.signal?.throwIfAborted();

  if (!(await input.authorize({ profile: database, backup: destination })))
    throw new Error('Offline owner operation was not authorized.');

  const identity = await input.device.identity();

  if (identity.uid !== uid) throw new Error('The current OS filesystem owner is required.');

  const receipt: { value?: ProfileBackup } = {};

  const store = await openOwnedStore({
    database,
    signal: input.signal,
    beforeInitialize: async (profile) => {
      receipt.value = await backupPinnedProfile({ profile, destination, uid });
    },
  });

  if (!receipt.value) {
    await store.close();
    throw new Error('Private backup did not complete.');
  }

  return { store, backup: receipt.value, identity };
};

const namedOwner = (store: OwnedStore) => {
  const principal = readOwnerRow(store);

  if (!principal?.username)
    throw new Error(
      'An existing named owner is required. Accounts cannot be automatically claimed.',
    );

  return { id: principal.id, username: principal.username, name: principal.name };
};

const isOwnedCredential = (store: OwnedStore, text: string, ownerId: string) => {
  try {
    return Boolean(findBinding(store, ownerId, parseCredential(JSON.parse(text)).id));
  } catch {
    // Anything that isn't a credential of this owner's is unknown private data.
    return false;
  }
};

// Moves this owner's old device proof aside, so a failed enrollment can put it back.
const retireCredential = async (
  store: OwnedStore,
  device: DeviceOptions,
  uid: number,
  ownerId: string,
) => {
  try {
    const text = await readPrivateFile(device.credential, uid);

    if (!isOwnedCredential(store, text, ownerId))
      throw new Error('The credential path belongs to unknown private data.');

    const canonical = await privateFilePath(device.credential, uid);
    const retired = `${canonical}.revoked-${randomBytes(16).toString('hex')}`;

    await rename(canonical, retired);

    return { canonical, retired };
  } catch (error) {
    if (!isMissing(error)) throw error;

    return undefined;
  }
};

export const enrollExistingLocalOwner = async (input: {
  database: string;
  backup: string;
  device: DeviceOptions;
  authorize: OfflineAuthorization;
  signal?: AbortSignal;
}) => {
  const { store, backup, identity } = await openBackedUpProfile(input);

  let moved: { canonical: string; retired: string } | undefined;
  let credential: { remove: () => Promise<void> } | undefined;

  try {
    const principal = namedOwner(store);

    await createSqliteFacade(store.connection, store.access).transaction(async () => {
      moved = await retireCredential(store, input.device, identity.uid, principal.id);
      disableLocalTrust(store, principal.id);
      credential = await enrollLocalDevice(store, principal.id, input.device);
    });

    return { owner: principal, backup, retiredCredential: moved?.retired };
  } catch (error) {
    if (credential) await credential.remove();

    if (moved) await rename(moved.retired, moved.canonical);

    throw error;
  } finally {
    await store.close();
  }
};
