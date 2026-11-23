import { captureGit } from '@/server/processes/git';

/** The default branch's usual names; a repository's own is what its remote's HEAD names. */
export const DEFAULT_BRANCHES: ReadonlySet<string> = new Set(['main', 'master']);

/** The folder in a worktree's private git folder that holds Visor's hooks, pre-push among them. */
export const PUSH_HOOKS = 'visor-hooks';

const ask = (args: readonly string[]) => captureGit(args, { timeout: 10_000 });

/**
 * The branch the repository's work merges into, as a ref to compare against and by its name here:
 * origin's default, else a local main or master.
 */
export const defaultBranch = async (repository: string) => {
  const origin = await ask([
    '-C',
    repository,
    'symbolic-ref',
    '--quiet',
    'refs/remotes/origin/HEAD',
  ]);

  if (origin.code === 0) {
    const ref = origin.stdout.trim();

    return { ref, name: ref.replace(/^refs\/remotes\/origin\//, '') };
  }

  for (const name of ['main', 'master']) {
    const local = await ask([
      '-C',
      repository,
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/heads/${name}`,
    ]);

    if (local.code === 0) return { ref: `refs/heads/${name}`, name };
  }

  return undefined;
};
