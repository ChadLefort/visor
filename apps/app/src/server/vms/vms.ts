import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';

import type { Vms } from './route';
import { actOnVm, createVm, listVms, startDesktop } from './vm-cli';

const logger = getLogger(['visor', 'vms']);

export const createVms = (
  profile: string,
  chats: {
    doing: Vms['doing'];
    wake: (folder: string) => Promise<void>;
    removed: () => Promise<void>;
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
    doing: chats.doing,
    create: ({ name, network }) =>
      createVm({ folder: join(profile, 'vms', name), network, clone: false }),
    act: async (action, folder) => {
      if (action !== 'fetch') closeDesktop(folder);

      const done = await actOnVm(action, folder);

      if (action === 'remove') await chats.removed();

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
