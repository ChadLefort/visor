import { RequestError } from '@visor/shared/responses';

import type { VmChatList } from './chat-list';
import type { Guests } from './guests';
import type { ListedVms } from './listed-vms';
import type { MadeWorktrees } from './made-worktrees';
import type { OwnerProfile } from './owner-profile';
import { post } from './start-post';

export const VM_GONE = 'That VM isn’t on this machine any more.';

const cannotReach = (error: unknown): never => {
  throw error instanceof RequestError && error.code === 'invalid-request'
    ? new RequestError('unavailable', error.message)
    : error;
};

type Options = {
  guests: Guests;
  list: VmChatList;
  listed: ListedVms;
  made: MadeWorktrees;
  owner: Pick<OwnerProfile, 'beforeChat'>;
};

export const createPassing = ({ guests, list, listed, made, owner }: Options) => ({
  holds: (vm: string) => listed.holds(vm).catch(cannotReach),
  expect: list.expect,
  isReady: guests.ready,
  isStarting: guests.starting,
  reach: async (vm: string, wakes: boolean) => {
    if (!wakes && guests.stateOf(vm) === 'stopped' && !(await listed.isMissing(vm))) {
      throw new RequestError('vm-stopped', 'Its VM is stopped.');
    }

    return guests.to(vm, { wakes }).catch(cannotReach);
  },
  prepare: async (vm: string, { project }: { project: boolean }) => {
    const guest = await guests.to(vm, { wakes: true }).catch(cannotReach);

    await made.use(vm);
    await owner.beforeChat(vm, guest.request);

    if (project) await post(guest, '/api/projects', { paths: [vm] });

    return guest;
  },
});

export type Passing = ReturnType<typeof createPassing>;
