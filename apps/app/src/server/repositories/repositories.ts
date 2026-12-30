import { access, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { FoundRepository } from '@visor/shared/projects/repositories';
import { RequestError } from '@visor/shared/responses';

import { createPromiseCache } from '~/server/cache/promises';
import { cliBuild } from '~/server/cli/executable';
import { managedProvider } from '~/server/workspaces/managed-cli';

export const isRepository = (path: string) =>
  access(join(path, '.git')).then(
    () => true,
    () => false,
  );

// A worktree's `.git` is a file pointing at its repository, so only a directory makes a repository.
export const ownsRepository = (path: string) =>
  stat(join(path, '.git')).then(
    (git) => git.isDirectory(),
    () => false,
  );

export const directoryRepositories = async (directory: string): Promise<FoundRepository[]> => {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);

  const found = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(async ({ name }) => {
        const path = join(directory, name);

        return (await ownsRepository(path)) ? { path, name } : undefined;
      }),
  );

  return found
    .filter((repository) => repository !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
};

type Provider = { id: string; generic: boolean };

export type RepositoryProvider = (path: string) => Promise<Provider | undefined>;

const PROVIDER_TIMEOUT = 10_000;

export const createRepositoryProvider = (
  ask: (
    path: string,
    executable: string,
    signal: AbortSignal,
  ) => Promise<Provider> = managedProvider,
): RepositoryProvider => {
  const answers = createPromiseCache<string, Provider>({ maxEntries: 200 });

  return async (path) => {
    const current = await cliBuild();

    if (!current) return undefined;

    return answers
      .read(`${current.build}\0${path}`, () =>
        ask(path, current.executable, AbortSignal.timeout(PROVIDER_TIMEOUT)),
      )
      .catch(() => undefined);
  };
};

export const repositoryProviders = (paths: readonly string[], providerOf: RepositoryProvider) =>
  Promise.all(paths.map(async (path) => ({ path, provider: await providerOf(path) })));

export const PROJECT_ERROR = 'Choose one of your projects.';

export const requireProject = (projects: readonly string[], path: string) => {
  if (!projects.includes(path)) throw new RequestError('invalid-request', PROJECT_ERROR);

  return path;
};
