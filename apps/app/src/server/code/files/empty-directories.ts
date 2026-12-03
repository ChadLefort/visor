import { isMissing } from '@visor/shared/fs-errors';

import { openDirectory } from '~/server/files/access';
import type { Handle } from '~/server/files/access';

import { refuseIgnored } from './code-access';

const WALK_MS = 1500;
const MAX_DIRECTORIES_READ = 40_000;
const MAX_FOUND = 2000;
const MAX_DEPTH = 6;
const BATCH = 64;

type Walk = { until: number; read: number };

const outOfRoom = ({ until, read }: Walk) => Date.now() > until || read >= MAX_DIRECTORIES_READ;

type Contents = { directories: string[]; other: boolean };

// A batch at a time, letting everything else run in between, so a big walk doesn't hold it up.
const readAll = async (root: Handle, directories: readonly string[], walk: Walk) => {
  const read = new Map<string, Contents>();

  for (const [index, path] of directories.entries()) {
    if (outOfRoom(walk)) break;

    if (index && index % BATCH === 0) {
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    }

    walk.read += 1;

    let directory = root.child('.');

    try {
      for (const part of path.split('/').filter(Boolean)) {
        const next = directory.child(part);

        directory.close();
        directory = next;
      }

      const entries = directory.entries().filter(({ name }) => name !== '.DS_Store');

      read.set(path, {
        directories: entries
          .filter((entry) => entry.directory && entry.name.toLowerCase() !== '.git')
          .map(({ name }) => (path ? `${path}/${name}` : name)),
        other: entries.some((entry) => !entry.directory || entry.name.toLowerCase() === '.git'),
      });
    } catch {
      read.set(path, { directories: [], other: true });
    } finally {
      directory.close();
    }
  }

  return read;
};

const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0));

export const findEmptyDirectories = async (root: string, files: readonly string[]) => {
  const walk: Walk = { until: Date.now() + WALK_MS, read: 0 };

  using directory = await openDirectory(root).catch((error: unknown) => {
    if (isMissing(error)) return undefined;

    throw error;
  });

  if (!directory) return [];

  const holding = new Set(['']);

  for (const file of files) {
    for (let path = parentOf(file); !holding.has(path); path = parentOf(path)) {
      holding.add(path);
    }
  }

  const read = await readAll(directory, [...holding], walk);

  const found: string[] = [];
  let level = [...read.values()].flatMap(({ directories }) =>
    directories.filter((path) => !holding.has(path)),
  );

  for (let depth = 0; depth < MAX_DEPTH && level.length && !outOfRoom(walk); depth += 1) {
    const ignored = new Set(
      await refuseIgnored(
        directory.path,
        level.map((path) => `${path}/`),
      ),
    );

    const allowed = level.filter((path) => !ignored.has(`${path}/`));
    const read = await readAll(directory, allowed, walk);

    level = [];

    for (const [path, { directories, other }] of read) {
      if (!other && !directories.length) found.push(path);
      else if (!other) level.push(...directories);
    }
  }

  return found.slice(0, MAX_FOUND).toSorted();
};
