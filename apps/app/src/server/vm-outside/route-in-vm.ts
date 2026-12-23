import type { LinkMember } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';

import { calledIn, isFromVmPath, NOT_FROM_VM, refusal } from '~/server/chats/instance-route';
import type { InstanceRoute } from '~/server/chats/instance-route';
import type { Asks } from '~/server/vm-runs/asks';

import type { GivenPlaces } from './given-places';

export const TURN_ON =
  'The owner can turn on Let VMs use your instances in Settings, Instances, on the computer this VM runs on.';

type Options = {
  given: Pick<GivenPlaces, 'list' | 'find'>;
  asks: Pick<Asks, 'call' | 'fetchBundle'>;
};

export const createRouteInVm = ({ given, asks }: Options): InstanceRoute => ({
  other: given.find,
  named: (name: string): LinkMember => {
    const places = given.list();

    const nameAt = (url: string) => places.find((place) => place.url === url)?.name;
    const found = places.find(({ url }) => url === name) ?? calledIn(places, name, nameAt);

    if (!found) throw refusal(name, places, TURN_ON);

    return found;
  },
  ask: async (url, path, body) => {
    if (!isFromVmPath(path)) throw new RequestError('invalid-request', NOT_FROM_VM);

    return asks.call({ place: url, path, body });
  },
  fetchBundle: asks.fetchBundle,
});
