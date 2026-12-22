import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { VmResult } from '@visor/shared/vms/vm-protocol';

import { bringBack } from '~/server/vm-visors/bring-back';

import type { Vms } from './route';
import { actOnVm, createVm, listVms, startDesktop } from './vm-cli';

const logger = getLogger(['visor', 'vms']);

export const createVms = (
  profile: string,
  chats: {
    wake: (folder: string) => Promise<void>;
    deleteVm: (folder: string) => Promise<VmResult<'remove'>>;
  },
): Vms => {
  const desktops = new Map<string, ReturnType<typeof startDesktop>>();

  const forget = (folder: string, opening: Promise<unknown>) => {
    if (desktops.get(folder) === opening) desktops.delete(folder);
  };

  const openDesktop = (folder: string) => {
    const opening = startDesktop(folder);

    desktops.set(folder, opening);
    opening.then(
      ({ exited }) => void exited.then(() => forget(folder, opening)),
      () => forget(folder, opening),
    );

    return opening;
  };

  const closeDesktop = (folder: string) => {
    const opening = desktops.get(folder);

    desktops.delete(folder);
    void opening?.then(
      ({ stop }) => stop(),
      () => undefined,
    );
  };

  return {
    list: listVms,
    bringBack,
    create: ({ name, network }) =>
      createVm({ folder: join(profile, 'vms', name), network, clone: false }),
    act: async (action, folder) => {
      if (action === 'remove') {
        const deleted = await chats.deleteVm(folder);

        closeDesktop(folder);

        return deleted;
      }

      if (action !== 'fetch') closeDesktop(folder);

      const done = await actOnVm(action, folder);

      if (action === 'start' || action === 'restart') {
        chats.wake(folder).catch((error: unknown) => {
          logger.warning('Couldn’t connect to the VM at {folder}: {error}', { folder, error });
        });
      }

      return done;
    },
    desktop: async (folder) => (await (desktops.get(folder) ?? openDesktop(folder))).desktop,
  };
};
