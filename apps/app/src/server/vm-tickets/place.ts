import type { StartVm } from '@visor/shared/chats/chats';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';

import type { VmVisors } from '~/server/vm-visors/service';

export const ticketVm = async (
  { tickets, runsIn }: Pick<VmVisors, 'tickets' | 'runsIn'>,
  key: string,
  project: string,
  vm: StartVm | undefined,
) => {
  if (await tickets.isHere(key)) return undefined;

  const started = await tickets.find(key);

  if (started && !started.starting?.error) return started.vm ?? NEW_VM;

  const chosen = vm === undefined ? await runsIn.usual({ folder: project, mode: 'worktree' }) : vm;

  if (started && !chosen) await tickets.drop(key);

  return chosen ?? undefined;
};
