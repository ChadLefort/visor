import { constants, lstatSync, realpathSync, unlinkSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

import { errorCode, isMissing } from '@visor/shared/fs-errors';

import { isPrivate } from '../files/private-files';
import type { PrivateKind } from '../files/private-files';

export const fail: () => never = () => {
  throw new Error('Local backend control storage is unsafe or changed.');
};

export const sameFile = (a: Stats, b: Stats) => a.dev === b.dev && a.ino === b.ino;

export const optionalStat = async (path: string) => {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }

    throw error;
  }
};

export const safeStat = (stat: Stats, uid: number, kind: PrivateKind) => {
  if (!isPrivate(stat, kind, uid)) fail();

  return stat;
};

const controlUid = (root: string, database: string) => {
  const uid = process.getuid?.();

  if (
    uid === undefined ||
    !isAbsolute(root) ||
    resolve(root) !== root ||
    !isAbsolute(database) ||
    resolve(database) !== database ||
    dirname(database) !== root ||
    /\p{Cc}/u.test(root + database)
  ) {
    fail();
  }

  return uid;
};

const createRuntime = async (runtime: string) => {
  await mkdir(runtime, { mode: 0o700 }).catch((error: unknown) => {
    if (errorCode(error) !== 'EEXIST') throw error;
  });
};

export const existingRoot = async (root: string) => {
  if (resolve(root) !== root) fail();

  const parent = dirname(root);

  if (!(await optionalStat(parent))) return undefined;

  const existing = join(await realpath(parent), basename(root));

  return (await optionalStat(existing)) ? existing : undefined;
};

const currentCheck =
  (root: string, runtime: string, uid: number, rootStat: Stats, runtimeStat: Stats) => () => {
    if (
      realpathSync(root) !== root ||
      !sameFile(safeStat(lstatSync(root), uid, 'directory'), rootStat) ||
      !sameFile(safeStat(lstatSync(runtime), uid, 'directory'), runtimeStat)
    ) {
      fail();
    }
  };

export const controlPaths = async (root: string, database: string, create: boolean) => {
  const uid = controlUid(root, database);
  const rootStat = await optionalStat(root);

  if (!rootStat) {
    if (create) {
      fail();
    }

    return undefined;
  }

  safeStat(rootStat, uid, 'directory');

  if ((await realpath(root)) !== root) {
    fail();
  }

  const databaseStat = await optionalStat(database);

  if (databaseStat) {
    safeStat(databaseStat, uid, 'file');
  }

  const runtime = join(root, 'runtime');

  if (create) {
    await createRuntime(runtime);
  }

  const runtimeStat = await optionalStat(runtime);

  if (!runtimeStat) {
    return undefined;
  }

  safeStat(runtimeStat, uid, 'directory');

  const assertCurrent = currentCheck(root, runtime, uid, rootStat, runtimeStat);

  return { root, database, runtime, uid, descriptor: join(runtime, 'backend.json'), assertCurrent };
};

export type ControlPaths = NonNullable<Awaited<ReturnType<typeof controlPaths>>>;

export const readRecord = async (paths: ControlPaths) => {
  paths.assertCurrent();

  const before = await optionalStat(paths.descriptor);

  if (!before) {
    return undefined;
  }

  safeStat(before, paths.uid, 'file');

  const file = await open(paths.descriptor, constants.O_RDONLY | constants.O_NOFOLLOW);

  try {
    const held = await file.stat();

    if (!sameFile(before, held) || held.size > 4096) {
      fail();
    }

    const bytes = Buffer.alloc(4097);
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
    const current = await lstat(paths.descriptor);

    paths.assertCurrent();
    safeStat(current, paths.uid, 'file');

    if (!sameFile(held, current) || current.size !== held.size || bytesRead > 4096) {
      fail();
    }

    return { text: bytes.subarray(0, bytesRead).toString('utf8'), identity: held };
  } finally {
    await file.close();
  }
};

export const removeExact = (paths: ControlPaths, path: string, identity: Stats) => {
  paths.assertCurrent();

  const current = lstatSync(path);

  if (!sameFile(current, identity)) {
    fail();
  }

  unlinkSync(path);
};
