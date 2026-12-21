import { join } from 'node:path';

import { RequestError } from '@visor/shared/responses';

import type { Vms } from './route';
import { actOnVm, createVm, listVms, startDesktop } from './vm-cli';

const listed = async (folder: string) => {
  const vm = (await listVms()).find((entry) => entry.folder === folder);

  if (!vm) throw new RequestError('not-found', `No VM belongs to ${folder}.`);

  return vm;
};

export const createVms = (profile: string): Vms => {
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
    create: ({ name, network }) => createVm(join(profile, 'vms', name), network),
    act: async (action, folder) => {
      await listed(folder);

      if (action !== 'fetch') closeDesktop(folder);

      return actOnVm(action, folder);
    },
    desktop: async (folder) => {
      const vm = await listed(folder);

      if (!vm.desktop) {
        throw new RequestError(
          'invalid-request',
          `${vm.name} has no desktop. Run devvm layer add desktop in ${vm.folder} to make it again with one.`,
        );
      }

      return (await (desktops.get(folder) ?? openDesktop(folder))).desktop;
    },
  };
};
