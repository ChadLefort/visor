import type { InstanceRoute } from '~/server/chats/instance-route';
import type { LinkedChats } from '~/server/chats/linked-chats';
import { repositoryIdentity } from '~/server/git/repository-identity';
import type { LinkService } from '~/server/link/service';
import type { PeerRuns } from '~/server/orchestration/peer-runs';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { createAsks } from '~/server/vm-runs/asks';
import { createVmDoor } from '~/server/vm-runs/door';
import type { VmDoorOptions } from '~/server/vm-runs/door';
import type { VmVisors } from '~/server/vm-visors/service';

import { createFromVmDoor } from './door';
import { createGivenPlaces } from './given-places';
import { createOutside } from './outside';
import { createOutsideRecords } from './records';
import { createRouteInVm } from './route-in-vm';

type Late = FeatureContext & { link: () => LinkService; vmVisors: () => VmVisors };

export const createInsideVm = (late: Omit<Late, 'vmVisors'>) => {
  const asks = createAsks();
  const given = createGivenPlaces(late, () => late.link().vmsChanged());

  return { asks, given, route: createRouteInVm({ given, asks }) };
};

export const createOutsideServices = (late: Late, route: InstanceRoute, cronsVm: string) => {
  const records = createOutsideRecords(late);
  const linked = () => late.vmVisors().linked;

  const outside = createOutside({
    records,
    cronsVm,
    view: () => late.link().view(),
    listed: () => linked().vms.last(),
    nameOf: (address) => route.other(address)?.name,
    tickets: (keys) => linked().tickets(keys),
    holds: async (vm, repository) => {
      const held = await Promise.all((await linked().repositoriesIn(vm)).map(repositoryIdentity));

      return held.includes(repository);
    },
    ask: route.ask,
    passing: () => late.vmVisors().passing,
    fetchBundle: route.fetchBundle,
  });

  return {
    outside,
    doors: (
      options: Pick<VmDoorOptions, 'vmChatFor' | 'vmRuns'>,
      linkedChats: () => LinkedChats,
      peerRuns: PeerRuns,
    ) => {
      const vmDoor = createVmDoor({ ...options, outside, records });

      return { vmDoor, fromVmDoor: createFromVmDoor({ linkedChats, peerRuns, vmDoor, records }) };
    },
  };
};
