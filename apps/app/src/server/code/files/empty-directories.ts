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

type DirectoryNode = { path?: string; children: Map<string, DirectoryNode> };

const directoryTree = (directories: readonly string[]): DirectoryNode => {
  const tree: DirectoryNode = { children: new Map() };

  for (const path of directories) {
    let current = tree;

    if (path) {
      for (const part of path.split('/')) {
        if (!part) continue;

        let next = current.children.get(part);

        if (!next) {
          next = { children: new Map() };
          current.children.set(part, next);
        }

        current = next;
      }
    }

    current.path = path;
  }

  return tree;
};

const readDirectory = (handle: Handle, path: string): Contents => {
  try {
    const directories: string[] = [];
    let other = false;

    for (const entry of handle.entries()) {
      if (entry.name === '.DS_Store') continue;

      if (entry.directory && entry.name.toLowerCase() !== '.git') {
        directories.push(path ? `${path}/${entry.name}` : entry.name);
      } else {
        other = true;
      }
    }

    return { directories, other };
  } catch {
    return { directories: [], other: true };
  }
};

const markUnreadable = (node: DirectoryNode, walk: Walk, read: Map<string, Contents>) => {
  if (outOfRoom(walk)) return;

  if (node.path !== undefined) {
    walk.read += 1;
    read.set(node.path, { directories: [], other: true });
  }

  for (const child of node.children.values()) {
    if (outOfRoom(walk)) break;

    markUnreadable(child, walk, read);
  }
};

const visit = async (
  handle: Handle,
  node: DirectoryNode,
  walk: Walk,
  read: Map<string, Contents>,
) => {
  if (outOfRoom(walk)) return;

  if (node.path !== undefined) {
    if (walk.read && walk.read % BATCH === 0) {
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      if (outOfRoom(walk)) return;
    }

    walk.read += 1;
    read.set(node.path, readDirectory(handle, node.path));
  }

  for (const [name, child] of node.children) {
    if (outOfRoom(walk)) break;

    let next: Handle;

    try {
      next = handle.child(name);
    } catch {
      markUnreadable(child, walk, read);
      continue;
    }

    try {
      await visit(next, child, walk, read);
    } finally {
      next.close();
    }
  }
};

// A batch at a time, letting everything else run in between, so a big walk doesn't hold it up.
const readAll = async (root: Handle, directories: readonly string[], walk: Walk) => {
  const read = new Map<string, Contents>();

  await visit(root, directoryTree(directories), walk, read);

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
