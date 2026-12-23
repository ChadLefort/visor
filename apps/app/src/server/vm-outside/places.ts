import type { LinkedVm, LinkMember, LinkView } from '@visor/shared/link/link';
import { machineOf, OWN_MACHINE, vmAddress, vmAt, vmHere } from '@visor/shared/link/vm-address';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { stableKey } from '~/server/chats/chat-key';
import { linkIdentity } from '~/server/link/application-link';
import type { SettingsRepository } from '~/server/settings/repository';

export type Place = { url: string; name: string };

export const GivenPlacesSchema = z.object({
  places: z.array(z.object({ url: z.string(), name: z.string() })),
});

const PLACE = /^https:\/\/place-[0-9a-f-]+\.invalid(?:\/in-vm\/vm-[0-9a-f-]+)?$/;

export const isPlace = (url: string) => PLACE.test(url);

export const placeOf = (vm: string, address: string) => {
  const machine = `https://${stableKey('place', [vm, machineOf(address)])}.invalid`;
  const folder = vmAt(address)?.folder;

  return folder ? vmAddress({ folder: `/${stableKey('vm', [vm, folder])}`, machine }) : machine;
};

type Known = {
  self: string;
  here: readonly LinkedVm[];
  machines: readonly LinkMember[];
  vms: readonly LinkMember[];
};

export const placesForVms = ({ self, here, machines, vms }: Known): Record<string, Place[]> => {
  const all = [{ url: OWN_MACHINE, name: self }, ...machines, ...vms];

  const without = (own?: string) =>
    all.filter(({ url }) => url !== own).map(({ url, name }) => ({ url, name }));

  return {
    [NEW_VM]: without(),
    ...Object.fromEntries(here.map((vm) => [vm.folder, without(vmHere(vm).url)])),
  };
};

type AllowedOptions = {
  settings: Pick<SettingsRepository, 'read' | 'watch'>;
  here: () => readonly LinkedVm[];
  changed: () => void;
};

export const createAllowedPlaces = ({ settings, here, changed }: AllowedOptions) => {
  let current: SettingsValues | undefined;

  const keep = (saved: SettingsValues) => {
    const isSame =
      current?.vmsUseInstances === saved.vmsUseInstances &&
      current?.instanceName === saved.instanceName;

    current = saved;

    if (!isSame) changed();
  };

  settings.watch(keep);

  return {
    load: async () => keep((await settings.read()).settings),
    forVms: (known: Pick<Known, 'machines' | 'vms'>): LinkView['forVms'] =>
      current?.vmsUseInstances
        ? placesForVms({ ...known, here: here(), self: linkIdentity(current).name })
        : undefined,
  };
};
