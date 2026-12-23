import { errorMessage } from '@visor/cli-shared/error-message';
import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { redact } from '@visor/cli-shared/managed/redact/redact';
import { vmStateOf } from '@visor/cli-shared/managed/vms/vm-workspace';
import { resultData } from '@visor/cli-shared/result';
import { lockedWorktreeRefusal } from '@visor/shared/git/worktree-record.node';

import { deleteBranch, removeWorktree, uncommittedFiles } from './git';
import type { Worktree } from './git';
import { runningServices } from './overview';

export type Failure = { message: string; tail: string[] };

export const splitFailure = (error: unknown): Failure => {
  const [message = '', ...tail] = redact(errorMessage(error)).trim().split('\n');

  return { message, tail };
};

export const startBeside = async (managed: ManagedClient, workspace: string, service: string) => {
  const running = runningServices(await managed.status(workspace));

  return managed.start({ workspace, services: [...running, service] });
};

type Removal = { repo: string; worktree: Worktree; force: boolean; withBranch: boolean };

export const removeWithServices = async (
  managed: ManagedClient,
  { repo, worktree, force, withBranch }: Removal,
) => {
  const { path, name, branch } = worktree;
  const { ownVm } = await vmStateOf(path);
  const refusal = ownVm ? undefined : await lockedWorktreeRefusal(path);

  if (refusal) throw new Error(refusal);

  if (!force && (await uncommittedFiles(path))) {
    throw new Error(`${name} has files that aren't committed. Nothing was removed.`);
  }

  await managed.remove(path);
  resultData(await removeWorktree(repo, path, force));

  if (!withBranch) return `Removed ${name}`;

  const deleted = await deleteBranch(repo, branch);

  return deleted.ok
    ? `Removed ${name} and its branch`
    : `Removed ${name}, but Git kept its branch: ${deleted.error.trim()}`;
};
