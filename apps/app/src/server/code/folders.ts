import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename } from 'node:path';

import type { CodeFolder } from '@visor/shared/code/code';
import type { Project, Ticket } from '@visor/shared/types';

type CodeItem = Pick<Ticket, 'key' | 'workspace' | 'repository' | 'branch'>;

/** Every folder the Code view may read: worktrees first, then projects and item repositories. */
export const codeFolders = (items: CodeItem[], projects: Project[]): CodeFolder[] => {
  const folders = new Map<string, CodeFolder>();

  const add = (path: string | undefined, detail: string, terminal?: string, name?: string) => {
    if (!path || folders.has(path)) return;

    const id = terminal ?? `code-${createHash('sha256').update(path).digest('hex').slice(0, 16)}`;

    folders.set(path, { path, name: name ?? basename(path), detail, terminal: id });
  };

  // Older worktrees have item-<id> folders, so they go by their branch.
  for (const item of items) add(item.workspace, `Worktree for ${item.key}`, item.key, item.branch);

  for (const project of projects) add(project.path, 'Project', undefined, project.name);

  for (const item of items) add(item.repository, 'Repository');

  return [...folders.values()];
};

/**
 * What a folder is, rather than what it's called: the same path renamed away and replaced, by a
 * symlink or another folder, is something else. Undefined for a folder that isn't there.
 */
export const folderIdentity = (path: string) =>
  lstat(path, { bigint: true }).then(
    (stats) => `${stats.dev}:${stats.ino}`,
    () => undefined,
  );

const readIdentities = async (paths: string[]) =>
  new Map(
    await Promise.all(paths.map(async (path) => [path, await folderIdentity(path)] as const)),
  );

/**
 * Whether the Code view may read a folder, asked on every file read, save and language server
 * message. The folders are read again once `version` moves, as it does with every commit that could
 * add or remove one, after `maxAgeMs` for what lives outside the Harness, like a folder renamed on
 * disk, at once after `forget`, or when a folder allowed before is no longer what it was.
 */
export const codeFolderCheck = (
  read: () => Promise<string[]>,
  version: () => number,
  maxAgeMs: number,
) => {
  type Known = { version: number; at: number; folders: Promise<Map<string, string | undefined>> };

  let known: Known | undefined;

  const current = (entry: Known | undefined): entry is Known =>
    entry !== undefined && entry.version === version() && Date.now() - entry.at < maxAgeMs;

  const folders = () => {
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
    allowed: async (folder: string): Promise<boolean> => {
      const reused = current(known) ? known : undefined;
      const list = await folders();

      if (!list.has(folder)) return false;

      if (!reused || (await folderIdentity(folder)) === list.get(folder)) return true;

      // Renamed away and replaced since it was allowed, so it's asked about afresh.
      if (known === reused) known = undefined;

      return (await folders()).has(folder);
    },
    forget: () => {
      known = undefined;
    },
  };
};
