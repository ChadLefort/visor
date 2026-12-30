import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename } from 'node:path';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeDirectory } from '@visor/shared/code/code';
import type { Project } from '@visor/shared/projects/projects';

import { createPromiseCache } from '~/server/cache/promises';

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
  const known = createPromiseCache<number, Map<string, string | undefined>>({ ttlMs: maxAgeMs });

  return {
    allowed: async (directory: string): Promise<boolean> => {
      let reused = true;

      const directories = (refresh = false) =>
        known.read(
          version(),
          () => {
            reused = false;

            return read().then(readIdentities);
          },
          refresh,
        );

      const list = await directories();

      if (!list.has(directory)) return false;

      if (!reused || (await directoryIdentity(directory)) === list.get(directory)) return true;

      return (await directories(true)).has(directory);
    },
    forget: known.clear,
  };
};
