import { access, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { FoundRepository } from '@visor/shared/repositories';
import { WorkflowControlError } from '@visor/shared/responses';

import { cliBuild, cliExecutable } from '@/server/cli/executable';
import { managedProvider } from '@/server/workspaces/managed-cli';

export const isRepository = (path: string) =>
  access(join(path, '.git')).then(
    () => true,
    () => false,
  );

// A worktree's `.git` is a file pointing at its repository, so only a folder makes a repository.
export const ownsRepository = (path: string) =>
  stat(join(path, '.git')).then(
    (git) => git.isDirectory(),
    () => false,
  );

/**
 * The git repositories directly inside a folder, leaving out hidden folders, and worktrees unless
 * `worktrees` keeps them.
 */
export const folderRepositories = async (
  folder: string,
  { worktrees = false } = {},
): Promise<FoundRepository[]> => {
  const entries = await readdir(folder, { withFileTypes: true }).catch(
    () => /* An unreadable folder has no repositories to offer. */ [],
  );

  const found = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(async ({ name }) => {
        const path = join(folder, name);

        const found = await (worktrees ? isRepository(path) : ownsRepository(path));

        return found ? { path, name } : undefined;
      }),
  );

  return found
    .filter((repository) => repository !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
};

type Provider = { id: string; generic: boolean };

/** Which provider visor picks for a repository, or undefined when it can't say. */
export type RepositoryProvider = (path: string) => Promise<Provider | undefined>;

// The provider command only reads the repository, so a CLI that takes longer isn't going to answer.
const PROVIDER_TIMEOUT = 10_000;

/**
 * Asks Visor's own CLI which provider serves a repository, remembering each answer until visor is
 * rebuilt or updated. A slow, failed or missing CLI says nothing, and is asked again next time.
 */
export const createRepositoryProvider = ({
  find = () => cliExecutable(),
  ask = managedProvider,
  timeout = PROVIDER_TIMEOUT,
}: {
  find?: () => string;
  ask?: (path: string, executable: string, signal: AbortSignal) => Promise<Provider>;
  timeout?: number;
} = {}): RepositoryProvider => {
  let answers = { build: '', byPath: new Map<string, Promise<Provider | undefined>>() };

  return async (path) => {
    const current = await cliBuild(find);

    if (!current) return undefined;

    if (answers.build !== current.build) answers = { build: current.build, byPath: new Map() };

    const { byPath } = answers;
    const known = byPath.get(path);

    if (known) return known;

    const answer = ask(path, current.executable, AbortSignal.timeout(timeout)).catch(() => {
      // Forgotten, so a CLI that was only slow this time is asked again.
      byPath.delete(path);

      return undefined;
    });

    byPath.set(path, answer);

    return answer;
  };
};

/** Each repository with the provider visor picks for it, which visor decides. */
export const repositoryProviders = (paths: readonly string[], providerOf: RepositoryProvider) =>
  Promise.all(paths.map(async (path) => ({ path, provider: await providerOf(path) })));

export const PROJECT_ERROR = 'Choose one of your projects.';

/** A folder tasks may work in, which has to be one of the owner's projects. */
export const requireProject = (projects: readonly string[], path: string) => {
  if (!projects.includes(path)) throw new WorkflowControlError('invalid-request', PROJECT_ERROR);

  return path;
};
