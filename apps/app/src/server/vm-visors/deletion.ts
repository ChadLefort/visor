import { WorktreeSchema } from '@visor/shared/projects/repositories';
import { RequestError } from '@visor/shared/responses';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import * as z from 'zod/mini';

import type { listVms } from '~/server/vms/vm-cli';

import { answerOf } from './answers';
import type { VmChatList } from './chat-list';
import type { Guests } from './guests';
import { hasPassword } from './passwords';
import { statusIn, uncommitted } from './unsaved';

type Options = {
  profile: string;
  list: VmChatList;
  guests: Guests;
  vms: typeof listVms;
  removeVm: (folder: string) => Promise<unknown>;
  startingIn: (vm: string) => boolean;
  leaveProjects: (vm: string) => Promise<void>;
  removed: (vm: string) => Promise<void>;
};

const refused = (message: string) => new RequestError('invalid-request', message);

const postProject = (path: string) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ paths: [path] }),
});

export const createVmDeletion = ({
  profile,
  list,
  guests,
  vms,
  removeVm,
  startingIn,
  leaveProjects,
  removed,
}: Options) => {
  const reach = (folder: string) =>
    guests.to(folder, { wakes: true }).catch((error: unknown) => {
      throw new RequestError(
        'unavailable',
        `${error instanceof RequestError ? error.message : 'Visor couldn’t reach this VM.'} The VM stays, because it can hold work that isn’t saved anywhere else. Try again once it works, or run devvm rm in ${folder} to delete it.`,
        { cause: error },
      );
    });

  const refuseStarting = (folder: string) => {
    if (startingIn(folder)) {
      throw refused(
        'A chat hasn’t started in this VM yet. Wait until it has, or remove that chat first.',
      );
    }
  };

  // oxlint-disable-next-line visor/comments -- devvm rm checks the clone and the worktrees inside it, and skips the ones beside it
  // Visor 0.3.0 and older put worktrees beside the clone. This check can go once no VM has one there.
  const refuseUncommittedBeside = async (folder: string) => {
    const guest = await reach(folder);

    await answerOf(await guest.request('/api/projects', postProject(folder)));

    const query = new URLSearchParams({ path: folder });

    const worktrees = z.parse(
      z.array(WorktreeSchema),
      await answerOf(await guest.request(`/api/repositories/worktrees?${query}`)),
    );

    const ofChats = (await list.chatsIn(folder)).flatMap(({ workspace }) =>
      workspace ? [pathInVm(workspace)] : [],
    );

    const beside = [...worktrees.map(({ path }) => path), ...ofChats].filter(
      (path) => !vmHolds(folder, path),
    );

    for (const path of new Set(beside)) {
      const { branch, changed } = await statusIn(guest, path).catch((error: unknown) => {
        throw new RequestError(
          'unavailable',
          `Visor couldn’t look for unsaved work in ${path} in the VM, so the VM stays. To delete it anyway, run devvm rm in ${folder}.`,
          { cause: error },
        );
      });

      if (changed) throw refused(`In ${path} in the VM, ${uncommitted(changed)}`);

      if (branch === null) {
        throw refused(
          `${path} in the VM isn’t on a branch, so its commits could be lost. Make a branch there first.`,
        );
      }
    }
  };

  return async (folder: string) => {
    const vm = (await vms()).find((each) => each.folder === folder);

    refuseStarting(folder);

    if (vm?.clone) {
      if (!(await hasPassword(profile, vm))) {
        throw refused(
          `Visor has no password for this VM, so it can’t look for unsaved work there. Run devvm rm in ${folder} to delete it.`,
        );
      }

      await refuseUncommittedBeside(folder);
    }

    refuseStarting(folder);
    await removeVm(folder);

    const tidied = removed(folder);

    guests.forget(folder);
    await list.forget((await list.chatsIn(folder)).map(({ key }) => key));
    await leaveProjects(folder);
    await tidied;

    return { removed: true as const };
  };
};
