import { RequestError } from '@visor/shared/responses';

import type { TicketGrant } from '~/server/vm-tickets/grants';
import { remoteOf } from '~/server/vm-visors/worktree';
import { actOnVm, findVm } from '~/server/vms/vm-cli';
import type { listVms } from '~/server/vms/vm-cli';

import type { OwnerGit } from './owner-git';

export type FetchedBranches = { remote: string; branches: ReadonlyMap<string, string> };

export const fetchFromVm = async (
  { vm: folder, project }: Pick<TicketGrant, 'vm' | 'project'>,
  git: OwnerGit,
  vms?: typeof listVms,
): Promise<FetchedBranches> => {
  const vm = await findVm(folder, vms);

  if (!vm) throw new RequestError('not-found', 'This VM was deleted.');

  if (!vm.clone) {
    throw new RequestError(
      'invalid-request',
      'This VM works on the owner’s own files, so only the owner can publish from there.',
    );
  }

  const remote = await remoteOf(project, vm);

  if (!remote) {
    throw new RequestError(
      'invalid-request',
      `${project} has no Git remote for its VM. The owner can add it again with devvm clone fetch.`,
    );
  }

  await actOnVm('fetch', folder);

  return { remote, branches: await git.remotes(remote) };
};
