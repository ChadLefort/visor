import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename } from 'node:path';

import type { CodeDirectory } from '@visor/shared/code/code';
import type { Project, Ticket } from '@visor/shared/types';

type CodeItem = Pick<Ticket, 'key' | 'workspace' | 'repository' | 'branch'>;

export const codeDirectories = (items: CodeItem[], projects: Project[]): CodeDirectory[] => {
  const directories = new Map<string, CodeDirectory>();

  const add = (path: string | undefined, detail: string, terminal?: string, name?: string) => {
    if (!path || directories.has(path)) return;

    const id = terminal ?? `code-${createHash('sha256').update(path).digest('hex').slice(0, 16)}`;

    directories.set(path, { path, name: name ?? basename(path), detail, terminal: id });
  };

  // A worktree goes by its branch.
  for (const item of items) add(item.workspace, `Worktree for ${item.key}`, item.key, item.branch);

  for (const project of projects) add(project.path, 'Project', undefined, project.name);

  for (const item of items) add(item.repository, 'Repository');

  return [...directories.values()];
};

// oxlint-disable-next-line visor/comments
/**
 * What a directory is, rather than what it's called: the same path renamed away and replaced, by a
 * symlink or another directory, is something else. Undefined for a directory that isn't there.
 */
export const directoryIdentity = (path: string) =>
  lstat(path, { bigint: true }).then(
    (stats) => `${stats.dev}:${stats.ino}`,
    () => undefined,
  );

const readIdentities = async (paths: string[]) =>
  new Map(
    await Promise.all(paths.map(async (path) => [path, await directoryIdentity(path)] as const)),
  );

export type KnownDirectory = (directory: string) => Promise<boolean>;

// oxlint-disable-next-line visor/comments
/**
 * Whether the Code view may read a directory, asked on every file read, save and language server
 * message. The directories are read again once `version` moves, as it does with every commit that could
 * add or remove one, after `maxAgeMs` for what lives outside the Harness, like a directory renamed on
 * disk, at once after `forget`, or when a directory allowed before is no longer what it was.
 */
export const codeDirectoryCheck = (
  read: () => Promise<string[]>,
  version: () => number,
  maxAgeMs: number,
) => {
  type Known = { version: number; at: number; folders: Promise<Map<string, string | undefined>> };

  let known: Known | undefined;

  const current = (entry: Known | undefined): entry is Known =>
    entry !== undefined && entry.version === version() && Date.now() - entry.at < maxAgeMs;

  const directories = () => {
    if (current(known)) return known.folders;

    const reading = read().then(readIdentities);
    const entry = { version: version(), at: Date.now(), folders: reading };

    known = entry;
    reading.catch(() => {
      if (known === entry) known = undefined;
    });

    return reading;
  };

  return {
    allowed: async (directory: string): Promise<boolean> => {
      const reused = current(known) ? known : undefined;
      const list = await directories();

      if (!list.has(directory)) return false;

      if (!reused || (await directoryIdentity(directory)) === list.get(directory)) return true;

      if (known === reused) known = undefined;

      return (await directories()).has(directory);
    },
    forget: () => {
      known = undefined;
    },
  };
};
