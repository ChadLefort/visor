import { execa } from 'execa';

import { exists } from './files';
import { ManagedError } from './provider';

/**
 * The worktree's Git folder, where visor keeps its managed state. Nothing when the folder is gone,
 * isn't in a repository, or its `.git` points at a repository that moved or was removed.
 */
export const findGitDir = async (workspace: string) => {
  if (!(await exists(workspace))) return undefined;

  const result = await execa('git', ['rev-parse', '--absolute-git-dir'], {
    cwd: workspace,
    reject: false,
  });

  return (result.exitCode === 0 && result.stdout.trim()) || undefined;
};

/** The worktree's Git folder, or a refusal that says why there isn't one. */
export const gitDir = async (workspace: string) => {
  const directory = await findGitDir(workspace);

  if (directory) return directory;

  throw new ManagedError(
    (await exists(workspace))
      ? `${workspace} isn't a Git worktree, so visor can't manage services there.`
      : `There's no folder at ${workspace}.`,
  );
};
