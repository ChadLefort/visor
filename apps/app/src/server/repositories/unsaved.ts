import { stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { parseWorktreeList } from '@visor/shared/git/worktree-list';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { gitIn } from '~/server/git/run';
import { changedFiles } from '~/server/git/status';

import { directoryRepositories, isRepository } from './repositories';

export const UnsavedSchema = z.object({
  path: z.string(),
  main: z.boolean(),
  changed: z.int(),
  loose: z.boolean(),
});

export type Unsaved = z.infer<typeof UnsavedSchema>;

export const lossIn = ({ path, main, changed, loose }: Unsaved) => {
  if (changed) {
    return `In ${path} in the VM, ${changed === 1 ? '1 changed file isn’t' : `${changed} changed files aren’t`} committed. Commit or discard ${changed === 1 ? 'it' : 'them'} first.`;
  }

  // oxlint-disable-next-line visor/comments -- devvm clone fetch saves what a clone's own detached HEAD holds, and not a worktree's
  return loose && !main
    ? `${path} in the VM isn’t on a branch, so its commits could be lost. Make a branch there first.`
    : undefined;
};

const hasLooseCommits = async (checkout: string) => {
  const git = gitIn(checkout);

  if ((await git.run(['symbolic-ref', '--quiet', 'HEAD'])).ok) return false;

  const held = ['--not', '--branches', '--remotes'];

  return (await git.read(['rev-list', '--max-count=1', 'HEAD', ...held])).trim() !== '';
};

const checkoutsOf = async (repository: string) => {
  const listed = await gitIn(repository).read(['worktree', 'list', '--porcelain']);

  return parseWorktreeList(listed).flatMap(({ path, prunable }, index) =>
    prunable ? [] : [{ path, main: index === 0 }],
  );
};

const isThere = (path: string) =>
  stat(path).then(
    () => true,
    (error: unknown) => {
      if (isMissing(error)) return false;

      throw error;
    },
  );

const inRepository = async (path: string): Promise<boolean> =>
  (await isRepository(path)) || (path !== dirname(path) && inRepository(dirname(path)));

const checkoutHolding = async (path: string) => {
  if (!(await isThere(path)) || !(await inRepository(path))) return undefined;

  return (await gitIn(path).read(['rev-parse', '--show-toplevel'])).trim();
};

export const unsavedWork = async (folder: string, directories: readonly string[]) => {
  const repositories = (await isRepository(folder))
    ? [folder]
    : (await directoryRepositories(folder)).map(({ path }) => path);

  if (!repositories.length) {
    throw new RequestError('unavailable', `There’s no Git repository in ${folder}.`);
  }

  const checkouts = new Map<string, boolean>();

  for (const { path, main } of (await Promise.all(repositories.map(checkoutsOf))).flat()) {
    checkouts.set(path, main);
  }

  for (const checkout of await Promise.all(directories.map(checkoutHolding))) {
    if (checkout && !checkouts.has(checkout)) checkouts.set(checkout, false);
  }

  const looked = await Promise.all(
    [...checkouts].map(async ([path, main]): Promise<Unsaved> => {
      const [changed, loose] = await Promise.all([changedFiles(path), hasLooseCommits(path)]);

      return { path, main, changed, loose };
    }),
  );

  return looked.filter(({ changed, loose }) => changed || loose);
};
