import { fetchClone, findVm } from '@visor/cli-shared/vms/devvm';
import { WITHOUT_HOOKS } from '@visor/shared/git/project-hooks.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { LIST_REMOTES, vmRemoteIn } from '@visor/shared/vms/vm-remote';
import { execa } from 'execa';

import { ManagedError } from '../provider';
import { ownVmOf, removeVmOf, vmStateOf } from './vm-workspace';

const gitIn = (workspace: string) => (args: string[]) =>
  execa('git', args, { cwd: workspace, reject: false });

const bringBack = async (workspace: string, vm: string) => {
  await fetchClone(workspace);

  const git = gitIn(workspace);
  const remote = vmRemoteIn((await git(LIST_REMOTES)).stdout, vm);

  if (!remote) {
    throw new ManagedError(
      `${workspace} has no Git remote for its VM, so the VM's commits can't come back and nothing was removed.`,
    );
  }

  const branch = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim();
  const theirs = `${remote}/${branch}`;
  const known = await git(['rev-parse', '--verify', '--quiet', `refs/remotes/${theirs}`]);

  if (!branch || known.exitCode !== 0) return;

  const ref = `refs/remotes/${theirs}`;
  const moved = await git([...WITHOUT_HOOKS, 'merge', '--ff-only', '--quiet', ref]);

  if (moved.exitCode === 0) return;

  throw new ManagedError(
    `${branch} here can't move to the VM's commits, so nothing was removed. They came as ${theirs}. To combine them, run git merge ${singleQuote(theirs)} in ${workspace}, then remove it again.\n${moved.stderr.trim().slice(-500)}`,
  );
};

// oxlint-disable-next-line visor/comments -- devvm rm refuses to lose changes that aren't committed, in the copy or a worktree inside it, and keeps the VM's other branches here as saved/
export const removeOwnCopy = async (workspace: string) => {
  const folder = await ownVmOf(workspace);

  if (!folder) return;

  const vm = await findVm(folder);

  if (!vm?.clone) return;

  if (!(await vmStateOf(workspace)).unfinished) await bringBack(folder, vm.name);

  await removeVmOf(folder);
};
