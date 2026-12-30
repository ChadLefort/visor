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
import { actOnVm, allowHost, blockedHosts, listVms } from './vm-cli';

const logger = getLogger(['visor', 'vms']);

const blockedIn = async (folder: string) =>
  (await blockedHosts(folder)).hosts.map(({ host, port }) => ({ host, port }));

export const createVms = (chats: {
  projectFiles: ProjectFiles;
  tickets: Pick<VmTickets, 'grantOf'>;
  chatInVm: (key: string) => Promise<Pick<Ticket, 'branch'> | undefined>;
  wake: (folder: string) => Promise<void>;
  deleteVm: (folder: string) => Promise<VmResult<'remove'>>;
}): Vms => ({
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
    if (action === 'remove') return chats.deleteVm(folder);

    const done = await actOnVm(action, folder, { confirmed });

    if (action === 'start' || action === 'restart') {
      chats.wake(folder).catch((error: unknown) => {
        logger.warning('Couldn’t connect to the VM at {folder}: {error}', { folder, error });
      });
    }

    return done;
  },
});
