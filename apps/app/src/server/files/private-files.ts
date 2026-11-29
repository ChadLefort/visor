import { constants } from 'node:fs';
import type { BigIntStats, Stats } from 'node:fs';
import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

export type PrivateKind = 'directory' | 'file' | 'socket';

/** Owned by `uid`, closed to group and others, and a real directory or a singly linked file. */
export const isPrivate = (stat: Stats | BigIntStats, kind: PrivateKind, uid: number) => {
  if (Number(stat.uid) !== uid || (Number(stat.mode) & 0o077) !== 0) return false;

  if (kind === 'directory') return stat.isDirectory();

  return Number(stat.nlink) === 1 && (kind === 'file' ? stat.isFile() : stat.isSocket());
};

export const privateStat = async (path: string, kind: PrivateKind, uid: number) => {
  const stat = await lstat(path);

  if (!isPrivate(stat, kind, uid)) throw new Error('Private local storage is unsafe.');

  return stat;
};

export const privateFilePath = async (path: string, uid: number, create = false) => {
  if (!isAbsolute(path) || /\p{Cc}/u.test(path)) {
    throw new Error('Provide an absolute private local path.');
  }

  const root = dirname(resolve(path));

  if (create) await mkdir(root, { recursive: true, mode: 0o700 });

  await privateStat(root, 'directory', uid);

  return join(await realpath(root), basename(path));
};

export const readPrivateFile = async (path: string, uid: number, limit = 8192) => {
  const canonical = await privateFilePath(path, uid);
  const before = await privateStat(canonical, 'file', uid);
  const handle = await open(canonical, constants.O_RDONLY | constants.O_NOFOLLOW);

  try {
    const held = await handle.stat();

    if (held.dev !== before.dev || held.ino !== before.ino || held.size > limit) {
      throw new Error('Private local authentication file changed or is too large.');
    }

    const data = Buffer.alloc(limit + 1);
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    const after = await privateStat(canonical, 'file', uid);

    if (
      bytesRead > limit ||
      after.dev !== held.dev ||
      after.ino !== held.ino ||
      after.size !== held.size
    ) {
      throw new Error('Private local authentication file changed or is too large.');
    }

    return data.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
};

export const syncPrivateParent = async (path: string) => {
  const directory = await open(
    dirname(path),
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );

  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
};

export const writePrivateFile = async (path: string, uid: number, contents: string) => {
  const canonical = await privateFilePath(path, uid, true);

  const handle = await open(
    canonical,
    constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
    0o600,
  );

  try {
    await handle.writeFile(contents);
    await handle.sync();
  } finally {
    await handle.close();
  }

  const identity = await privateStat(canonical, 'file', uid);

  await syncPrivateParent(canonical);

  return {
    path: canonical,
    remove: async () => {
      const current = await privateStat(canonical, 'file', uid);

      if (current.dev !== identity.dev || current.ino !== identity.ino) {
        throw new Error('Private file identity changed.');
      }

      await unlink(canonical);
      await syncPrivateParent(canonical);
    },
  };
};
