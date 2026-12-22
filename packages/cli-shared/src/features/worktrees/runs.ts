import {
  restartContainer,
  runningServices,
  startContainer,
} from '@visor/cli-shared/features/dev-containers/dev-containers';
import type { DevWorktree } from '@visor/cli-shared/features/dev-containers/dev-containers';
import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { resultData } from '@visor/cli-shared/result';
import { lockedWorktreeRefusal } from '@visor/shared/git/worktree-record.node';

import { deleteBranch, ensureBranch, removeWorktree, uncommittedFiles } from './git';

const needDocker = async (managed: ManagedClient) => {
  if (!(await managed.docker.ready())) {
    throw new Error("Docker isn't running. Start Docker Desktop, then try again.");
  }
};

type ContainerStart = {
  repo: string;
  worktree: DevWorktree;
  services: string[];
  baseRef?: string;
};

export const startInContainer = async (
  managed: ManagedClient,
  { repo, worktree, services, baseRef }: ContainerStart,
) => {
  await needDocker(managed);

  if (baseRef) resultData(await ensureBranch(repo, worktree.branch, baseRef));

  return startContainer(managed, { repo, worktree, services });
};

type Start = { worktree: DevWorktree; services: string[] };

export const startServices = (
  managed: ManagedClient,
  repo: string,
  { worktree, services }: Start,
) =>
  worktree.mode === 'container'
    ? startInContainer(managed, { repo, worktree, services })
    : managed.start({ workspace: worktree.path, services });

export const startBeside = async (
  managed: ManagedClient,
  repo: string,
  { worktree, services }: Start,
) => {
  const running = runningServices(await managed.status(worktree.path));

  return startServices(managed, repo, { worktree, services: [...running, ...services] });
};

export const restartServices = async (managed: ManagedClient, { worktree, services }: Start) => {
  await needDocker(managed);

  return restartContainer(managed, worktree.path, services);
};

type Removal = { repo: string; worktree: DevWorktree; force: boolean; withBranch: boolean };

export const removeWithServices = async (
  managed: ManagedClient,
  { repo, worktree, force, withBranch }: Removal,
) => {
  const { path, name, branch } = worktree;
  const refusal = await lockedWorktreeRefusal(path);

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
