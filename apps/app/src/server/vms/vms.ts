import { join } from 'node:path';

import { requireProject } from '~/server/repositories/repositories';

import type { Vms } from './route';
import { actOnVm, createVm, listVms, startDesktop } from './vm-cli';

export const createVms = (profile: string, projects: () => Promise<string[]>): Vms => {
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
    create: ({ name, network }) =>
      createVm({ folder: join(profile, 'vms', name), network, gitProtect: true }),
    // oxlint-disable-next-line visor/comments -- devvm's Git protection locks .git/config and hooks on the Mac
    // Its folder is the owner's own checkout, where devvm's locks would stop their Git commands.
    createForProject: async ({ project, network }) =>
      createVm({
        folder: requireProject(await projects(), project),
        network,
        gitProtect: false,
      }),
    act: async (action, folder) => {
      if (action !== 'fetch') closeDesktop(folder);

      return actOnVm(action, folder);
    },
    desktop: async (folder) => (await (desktops.get(folder) ?? openDesktop(folder))).desktop,
  };
};
