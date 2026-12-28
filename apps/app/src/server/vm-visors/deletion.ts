import { RequestError } from '@visor/shared/responses';

import { findVm } from '~/server/vms/vm-cli';
import type { listVms } from '~/server/vms/vm-cli';

import type { VmChatList } from './chat-list';
import type { Guests } from './guests';
import { hasPassword } from './passwords';
import { refuseUnsaved } from './unsaved';

type Options = {
  profile: string;
  list: VmChatList;
  guests: Pick<Guests, 'to' | 'forget'>;
  vms: typeof listVms;
  removeVm: (folder: string) => Promise<unknown>;
  startingIn: (vm: string) => boolean;
  leaveProjects: (vm: string) => Promise<void>;
  removed: (vm: string) => Promise<void>;
};

const refused = (message: string) => new RequestError('invalid-request', message);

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

  return async (folder: string) => {
    const vm = await findVm(folder, vms);

    refuseStarting(folder);

    const chats = await list.chatsIn(folder);
    const known = vm !== undefined && (await hasPassword(profile, vm));

    if (vm?.clone && !vm.missing && (known || chats.length)) {
      if (!known) {
        throw refused(
          `Visor has no password for this VM, so it can’t look for unsaved work there. Run devvm rm in ${folder} to delete it.`,
        );
      }

      await refuseUnsaved(await reach(folder), {
        folder,
        chats,
        leavesCopy: true,
      });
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
