import { randomUUID } from 'node:crypto';
import { link, lstat, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import { eq } from 'drizzle-orm';

import { hashKey } from '@/server/auth/key-hash';
import type { OwnedStore } from '@/server/database/owned-store';
import { settings } from '@/server/database/schema';
import {
  privateFilePath,
  privateStat,
  readPrivateFile,
  syncPrivateParent,
  writePrivateFile,
} from '@/server/files/private-files';

import { parseSettings, readStoredSettings, retiredProjectsFolder } from './settings';

type Identity = Awaited<ReturnType<typeof lstat>>;

type FileSettings = {
  revision: number;
  settings: SettingsValues;
  identity: Identity;
  /** A Projects folder saved before projects replaced it, until startup carries it over. */
  projectsFolder?: string;
};

const fingerprint = (value: SettingsValues) => hashKey(JSON.stringify(parseSettings(value)));

const marker = (value: SettingsValues) =>
  JSON.stringify({
    format: 'visor/file-settings',
    version: 1,
    fingerprint: fingerprint(value),
  });

type FileContext = {
  store: Pick<OwnedStore, 'db'>;
  canonical: string;
  uid: number;
  last?: FileSettings;
};

const readSettingsFile = async ({ canonical, uid }: FileContext) => {
  const before = await privateStat(canonical, 'file', uid);
  const value: unknown = JSON.parse(await readPrivateFile(canonical, uid, 128 * 1024));
  const after = await privateStat(canonical, 'file', uid);

  if (
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.mtimeMs !== after.mtimeMs ||
    before.ctimeMs !== after.ctimeMs
  ) {
    throw new Error('Settings file changed while reading. Reload before saving.');
  }

  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('version' in value) ||
    value.version !== 1 ||
    !('settings' in value) ||
    Object.keys(value).length !== 2
  ) {
    throw new Error('Invalid settings file format or version.');
  }

  return {
    settings: readStoredSettings(value.settings),
    identity: after,
    projectsFolder: retiredProjectsFolder(value.settings),
  };
};

const writeSettingsFile = async (
  { canonical, uid }: Pick<FileContext, 'canonical' | 'uid'>,
  value: SettingsValues,
  expected?: Identity,
) => {
  const temporary = `${canonical}.${randomUUID()}.tmp`;
  const contents = `${JSON.stringify({ version: 1, settings: value }, null, 2)}\n`;

  if (Buffer.byteLength(contents) > 128 * 1024) {
    throw new Error('Settings file is too large.');
  }

  try {
    await writePrivateFile(temporary, uid, contents);
    await privateFilePath(canonical, uid);

    if (expected) {
      const current = await privateStat(canonical, 'file', uid);

      if (
        current.dev !== expected.dev ||
        current.ino !== expected.ino ||
        current.mtimeMs !== expected.mtimeMs ||
        current.ctimeMs !== expected.ctimeMs
      ) {
        throw new Error('Settings file changed. Reload before saving.');
      }

      await rename(temporary, canonical);
    } else {
      // A file that's already there wins over a new profile's initial settings.
      await link(temporary, canonical);
      await unlink(temporary);
    }

    await syncPrivateParent(canonical);
  } finally {
    await unlink(temporary).catch((error: unknown) => {
      if (!isMissing(error)) {
        throw error;
      }
    });
  }
};

const settingsRow = (store: Pick<OwnedStore, 'db'>) => {
  const current = store.db.select().from(settings).where(eq(settings.singleton, 1)).get();

  if (!current) {
    throw new Error('Application settings have not been initialized.');
  }

  return current;
};

const ownerUid = () => {
  const uid = process.getuid?.();

  if (uid === undefined) {
    throw new Error('File settings require an OS filesystem owner.');
  }

  return uid;
};

/** The owner's settings live in config.json beside the profile database. */
const settingsFilePath = (database: string) => join(dirname(database), 'config.json');

/** Writes a new profile's settings file; one already there wins. Returns the row's metadata. */
export const createSettingsFile = async (database: string, value: SettingsValues) => {
  const uid = ownerUid();
  const canonical = await privateFilePath(settingsFilePath(database), uid);

  try {
    await writeSettingsFile({ canonical, uid }, value);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error;
    }
  }

  return marker(value);
};

const sameIdentity = (left: Identity, right: Identity) =>
  left.dev === right.dev &&
  left.ino === right.ino &&
  left.size === right.size &&
  left.mtimeMs === right.mtimeMs &&
  left.ctimeMs === right.ctimeMs;

const readFileSettings = async (context: FileContext): Promise<FileSettings> => {
  const { store, canonical, uid } = context;

  // Read on nearly every request, so an unchanged file is answered from the last read: one stat
  // instead of reading, parsing and checking it again.
  if (
    context.last &&
    sameIdentity(context.last.identity, await privateStat(canonical, 'file', uid))
  )
    return { ...context.last, settings: structuredClone(context.last.settings) };

  const file = await readSettingsFile(context);
  const value = marker(file.settings);

  const current = store.db.transaction((tx) => {
    const current = settingsRow(store);

    if (current.value === value) {
      return current;
    }

    const next = { revision: current.revision + 1, value };

    tx.update(settings).set(next).where(eq(settings.singleton, 1)).run();

    return next;
  });

  context.last = {
    ...file,
    revision: current.revision,
    settings: structuredClone(file.settings),
  };

  return { ...file, revision: current.revision };
};

const writeFileSettings = async (context: FileContext, revision: number, value: SettingsValues) => {
  const current = await readFileSettings(context);

  if (current.revision !== revision) {
    throw new RequestError('settings-conflict', 'Settings changed. Reload before saving.');
  }

  await writeSettingsFile(context, value, current.identity);
  context.store.db
    .update(settings)
    .set({ revision: revision + 1, value: marker(value) })
    .where(eq(settings.singleton, 1))
    .run();
};

export const openFileSettings = async (store: Pick<OwnedStore, 'db' | 'path'>) => {
  const uid = ownerUid();
  const canonical = await privateFilePath(settingsFilePath(store.path), uid);
  const context: FileContext = { store, canonical, uid };

  return {
    read: () => readFileSettings(context),
    write: (revision: number, value: SettingsValues) => writeFileSettings(context, revision, value),
  };
};
