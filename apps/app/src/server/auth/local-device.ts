import { randomBytes } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import { lstat, unlink } from 'node:fs/promises';

import { isMissing } from '@visor/shared/fs-errors';
import { and, eq } from 'drizzle-orm';

import type { OwnedStore } from '~/server/database/owned-store';
import { deviceBinding } from '~/server/database/schema';
import {
  isPrivate,
  privateFilePath,
  privateStat,
  readPrivateFile,
  syncPrivateParent,
  writePrivateFile,
} from '~/server/files/private-files';

import { hashKey, keyMatches } from './key-hash';

export type LocalIdentity = { uid: number; device: string };

export type DeviceOptions = { credential: string; identity: () => Promise<LocalIdentity> };

// The profile file this owner trusts on this machine. The file's disk number is left out: macOS
// can renumber disks on any reboot, and the path and inode already name the file.
const identityFor = async (store: OwnedStore, ownerId: string, identity: LocalIdentity) => {
  const file = await lstat(store.path, { bigint: true });

  if (
    !Number.isSafeInteger(identity.uid) ||
    identity.uid < 0 ||
    !/^[a-f0-9]{64}$/.test(identity.device) ||
    !isPrivate(file, 'file', identity.uid)
  )
    throw new Error('The current OS owner cannot establish local device trust.');

  const profile = store.path;
  const ino = file.ino.toString();
  const { uid, device } = identity;

  return hashKey(JSON.stringify({ ownerId, profile, ino, uid, device }));
};

/** A device credential file's contents: version 1, a 32-hex binding id and its 64-character key. */
export const parseCredential = (value: unknown) => {
  if (
    !value ||
    typeof value !== 'object' ||
    !('version' in value) ||
    value.version !== 1 ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !/^[a-f0-9]{32}$/.test(value.id) ||
    !('key' in value) ||
    typeof value.key !== 'string' ||
    !/^[A-Za-z0-9_-]{64}$/.test(value.key) ||
    Object.keys(value).length !== 3
  )
    throw new Error('Private device credential is invalid.');

  return { id: value.id, key: value.key };
};

const readCredential = async (path: string, uid: number) =>
  parseCredential(JSON.parse(await readPrivateFile(path, uid)));

/** The owner's binding with this id; another owner's binding is never returned. */
export const findBinding = (store: Pick<OwnedStore, 'db'>, ownerId: string, id: string) =>
  store.db
    .select()
    .from(deviceBinding)
    .where(and(eq(deviceBinding.id, id), eq(deviceBinding.ownerId, ownerId)))
    .get();

export const verifyLocalDevice = async (
  store: OwnedStore,
  ownerId: string,
  options: DeviceOptions,
) => {
  try {
    // Missing external proof must fail before consulting a platform identity provider.
    const uid = process.getuid?.();

    if (uid === undefined) return null;

    const value = await readCredential(options.credential, uid);
    const identity = await identityFor(store, ownerId, await options.identity());

    const binding = findBinding(store, ownerId, value.id);

    if (
      !binding?.enabled ||
      binding.identity !== identity ||
      !/^[a-f0-9]{64}$/.test(binding.keyHash)
    )
      return null;

    if (!keyMatches(binding.keyHash, value.key)) return null;

    return binding.id;
  } catch {
    // An unreadable or invalid device binding never proves local ownership.

    return null;
  }
};

// The credential on disk must match a binding this owner holds before it may be removed.
const requireOwnedBinding = (
  store: OwnedStore,
  ownerId: string,
  value: Awaited<ReturnType<typeof readCredential>>,
) => {
  const binding = findBinding(store, ownerId, value.id);

  if (
    !binding ||
    !/^[a-f0-9]{64}$/.test(binding.keyHash) ||
    !keyMatches(binding.keyHash, value.key)
  )
    throw new Error('Existing device proof cannot be safely invalidated.');
};

const requireSameFile = async (path: string, before: BigIntStats, uid: number) => {
  const current = await lstat(path, { bigint: true });

  if (current.dev !== before.dev || current.ino !== before.ino || !isPrivate(current, 'file', uid))
    throw new Error('Existing device proof changed during revocation.');
};

export const revokeCurrentDeviceCredential = async (
  store: OwnedStore,
  ownerId: string,
  options: DeviceOptions,
) => {
  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('The current OS filesystem owner is required.');

  const path = await privateFilePath(options.credential, uid);

  const before = await lstat(path, { bigint: true }).catch(async (error) => {
    if (isMissing(error)) {
      await privateFilePath(options.credential, uid);

      return null;
    }

    throw error;
  });

  if (!before) return;

  let value: Awaited<ReturnType<typeof readCredential>>;

  try {
    await privateStat(path, 'file', uid);
    value = await readCredential(path, uid);
  } catch (error) {
    throw new Error('Existing device proof cannot be safely invalidated.', { cause: error });
  }

  requireOwnedBinding(store, ownerId, value);
  await privateFilePath(options.credential, uid);
  await privateStat(path, 'file', uid);
  await requireSameFile(path, before, uid);
  await unlink(path);
  await syncPrivateParent(path);
};

export const enrollLocalDevice = async (
  store: OwnedStore,
  ownerId: string,
  options: DeviceOptions,
) => {
  const identity = await options.identity();

  const binding = {
    id: randomBytes(16).toString('hex'),
    ownerId,
    identity: await identityFor(store, ownerId, identity),
    keyHash: '',
    enabled: true,
  };

  const key = randomBytes(48).toString('base64url');

  binding.keyHash = hashKey(key);

  const file = await writePrivateFile(
    options.credential,
    identity.uid,
    JSON.stringify({ version: 1, id: binding.id, key }),
  );

  try {
    store.db.insert(deviceBinding).values(binding).run();
  } catch (error) {
    await file.remove();
    throw error;
  }

  return { id: binding.id, remove: file.remove };
};
