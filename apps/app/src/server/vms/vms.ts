import { getLogger } from '@logtape/logtape';
import type { Ticket } from '@visor/shared/chats/ticket';
import { BRANCH_NAME } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';
import type { VmResult } from '@visor/shared/vms/vm-protocol';

import type { ProjectFiles } from '~/server/project-files/giving';
import { codeFilesIn } from '~/server/vm-branches/code-files';
import type { VmTickets } from '~/server/vm-tickets/tickets';
import { bringBack } from '~/server/vm-visors/bring-back';
import { defaultBranch } from '~/server/workspaces/git-policy';

import type { Vms } from './route';
import { actOnVm, allowHost, blockedHosts, listVms, startDesktop } from './vm-cli';

const logger = getLogger(['visor', 'vms']);

const blockedIn = async (folder: string) =>
  (await blockedHosts(folder)).hosts.map(({ host, port }) => ({ host, port }));

export const createVms = (chats: {
  projectFiles: ProjectFiles;
  tickets: Pick<VmTickets, 'grantOf'>;
  chatInVm: (key: string) => Promise<Pick<Ticket, 'branch'> | undefined>;
  wake: (folder: string) => Promise<void>;
  deleteVm: (folder: string) => Promise<VmResult<'remove'>>;
}): Vms => {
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
    blocked: blockedIn,
    allow: async (folder, host) => {
      await allowHost(folder, host);

      return blockedIn(folder);
    },
    files: chats.projectFiles,
    codeFiles: async (key) => {
      const project = (await chats.tickets.grantOf(key))?.project;
      const branch = (await chats.chatInVm(key))?.branch;
      const base = project && (await defaultBranch(project));

      if (!base || !branch || !BRANCH_NAME.test(branch)) return [];

      return codeFilesIn(project, base.ref, `refs/heads/${branch}`).catch((error: unknown) => {
        if (error instanceof RequestError) return [];

        throw error;
      });
    },
    act: async (action, folder, confirmed) => {
      if (action === 'remove') {
        const deleted = await chats.deleteVm(folder);

        closeDesktop(folder);

        return deleted;
      }

      if (action !== 'fetch') closeDesktop(folder);

      const done = await actOnVm(action, folder, { confirmed });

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
