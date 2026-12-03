import { execa } from 'execa';

import { exists } from './files';
import { ManagedError } from './provider';

export const findGitDir = async (workspace: string) => {
  if (!(await exists(workspace))) return undefined;

  const result = await execa('git', ['rev-parse', '--absolute-git-dir'], {
    cwd: workspace,
    reject: false,
  });

  return (result.exitCode === 0 && result.stdout.trim()) || undefined;
};

export const gitDir = async (workspace: string) => {
  const directory = await findGitDir(workspace);

  if (directory) return directory;

  throw new ManagedError(
    (await exists(workspace))
      ? `${workspace} isn't a Git worktree, so visor can't manage services there.`
      : `There's no directory at ${workspace}.`,
  );
};
