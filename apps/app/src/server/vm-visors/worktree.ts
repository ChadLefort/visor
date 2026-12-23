import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { chatTickets } from '@visor/shared/chats/chats';
import type { NewChatInput } from '@visor/shared/chats/chats';
import { RequestError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import { branchStem } from '~/server/orchestration/stem';
import { captureGit } from '~/server/processes/git';
import { removeWorktree, uncommittedChanges } from '~/server/repositories/worktrees';
import { actOnVm, listVms } from '~/server/vms/vm-cli';
import { defaultBranch } from '~/server/workspaces/git-policy';

import type { MadeWorktree } from './made-worktrees';

const ADD_TIMEOUT_MS = 120_000;

const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];

export const git = (project: string, args: string[]) =>
  captureGit(['-C', project, ...args], { timeout: ADD_TIMEOUT_MS });

const taken = async (project: string, path: string, branch: string) =>
  (await stat(path).catch(() => undefined)) !== undefined ||
  (await git(project, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).ok;

const freeBranch = async (project: string, directory: string, stem: string) => {
  for (let attempt = 1; ; attempt++) {
    const branch = attempt === 1 ? stem : `${stem}-${attempt}`;

    if (!(await taken(project, join(directory, branch), branch))) return branch;
  }
};

export const addVmWorktree = async (
  project: string,
  directory: string,
  { content, links }: Pick<NewChatInput, 'content' | 'links'>,
): Promise<MadeWorktree> => {
  const [ticket] = chatTickets({
    ...(links?.linkedTicket ? { linkedTicket: links.linkedTicket } : {}),
    ...(links?.linkedTickets ? { linkedTickets: links.linkedTickets } : {}),
  });

  const stem = branchStem({ key: ticket?.key ?? newChatKey(), summary: content });
  const branch = await freeBranch(project, directory, stem);
  const path = join(directory, branch);
  const base = (await defaultBranch(project))?.name ?? 'HEAD';

  const added = await git(project, [...NO_HOOKS, 'worktree', 'add', '-b', branch, path, base]);

  if (!added.ok) {
    throw new RequestError(
      'unavailable',
      `The worktree couldn't be made: ${added.stderr.trim().split('\n').at(-1) || 'git failed.'}`,
    );
  }

  return { path, project, branch, used: false };
};

export const requireCommitted = async (path: string) => {
  if (!(await uncommittedChanges(path))) return;

  throw new RequestError(
    'invalid-request',
    'Its worktree on this computer has changes that aren’t committed. Commit or discard them first.',
  );
};

const removeFrom = async ({ path, project, branch }: MadeWorktree, deletes: '-d' | '-D') => {
  await requireCommitted(path);
  await actOnVm('remove', path);
  await removeWorktree(project, path);
  await git(project, ['branch', deletes, branch]);
};

export const discardVmWorktree = (made: MadeWorktree) => removeFrom(made, '-D');

export const remoteOf = async (project: string, vm: Pick<Vm, 'name'>) => {
  const { stdout } = await git(project, ['config', '--get-regexp', String.raw`^remote\..*\.url$`]);

  return stdout
    .split('\n')
    .map((line) => line.split(' '))
    .find(([, url]) => url?.startsWith(`${vm.name}:`))?.[0]
    ?.slice('remote.'.length, -'.url'.length);
};

export const fastForward = (path: string, ref: string) =>
  git(path, [...NO_HOOKS, 'merge', '--ff-only', ref]);

// oxlint-disable-next-line visor/comments -- devvm rm refuses to lose uncommitted changes, and keeps unmerged branches as saved/
/**
 * Brings a VM's commits back to its branch on this computer, then takes the VM and the worktree
 * away. The branch stays when it has commits of its own, and so does a worktree that something on
 * this computer still uses.
 */
export const retireVmWorktree = async (
  made: MadeWorktree,
  { keepsWorktree }: { keepsWorktree: boolean },
) => {
  const { path, project, branch } = made;
  const vm = (await listVms()).find(({ folder }) => folder === path);
  const remote = vm && (await remoteOf(project, vm));

  if (remote) {
    await actOnVm('fetch', path);
    await fastForward(path, `refs/remotes/${remote}/${branch}`);
  }

  if (keepsWorktree) await actOnVm('remove', path);
  else await removeFrom(made, '-d');
};
