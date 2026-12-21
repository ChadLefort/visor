import { join } from 'node:path';

import { exists } from '../files';
import { getInstallCommand, getPackageManagerLockfile } from '../plan';
import { ManagedError } from '../provider';

type InstallRun = (
  command: string,
  args: string[],
) => Promise<{ output: string; exitCode: number | null }>;

export const installPackages = async (workspace: string, run: InstallRun) => {
  if (!(await exists(join(workspace, 'package.json')))) return undefined;

  // oxlint-disable-next-line visor/comments -- a git worktree checks out the whole repository
  // The worktree is the repository root, so a lockfile found in a parent directory isn't its own.
  const lockfile = getPackageManagerLockfile(workspace);

  if (!lockfile || lockfile.startsWith('..')) return undefined;

  const { command, args } = getInstallCommand(workspace, { frozen: true });
  const line = [command, ...args].join(' ');
  const { output, exitCode } = await run(command, args);

  if (exitCode !== 0) throw new ManagedError(`${line} failed:\n${output.slice(-2000)}`);

  return line;
};
