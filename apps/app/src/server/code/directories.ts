import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename } from 'node:path';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeDirectory } from '@visor/shared/code/code';
import type { Project } from '@visor/shared/projects/projects';

type CodeItem = Pick<Ticket, 'key' | 'workspace' | 'repository' | 'branch'>;

export const codeDirectories = (items: CodeItem[], projects: Project[]): CodeDirectory[] => {
  const directories = new Map<string, CodeDirectory>();

  const add = (
    path: string | undefined,
    detail: string,
    terminal?: string,
    name?: string,
    mainCheckout?: string,
  ) => {
    if (!path || directories.has(path)) return;

    const id = terminal ?? `code-${createHash('sha256').update(path).digest('hex').slice(0, 16)}`;

    directories.set(path, {
      path,
      name: name ?? basename(path),
      detail,
      terminal: id,
      ...(mainCheckout && mainCheckout !== path ? { mainCheckout } : {}),
    });
  };

  // A worktree goes by its branch.
  for (const item of items) {
    add(item.workspace, `Worktree for ${item.key}`, item.key, item.branch, item.repository);
  }

  for (const project of projects) add(project.path, 'Project', undefined, project.name);

  for (const item of items) add(item.repository, 'Repository');

  return [...directories.values()];
};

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
