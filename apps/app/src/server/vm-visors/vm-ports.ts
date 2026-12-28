import { MANAGED_PORTS, PortRangeSchema } from '@visor/shared/network';
import type { PortRange } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';

import type { listVms } from '~/server/vms/vm-cli';

import { vmPortsPath } from './paths';
import { readSaved, writeSaved } from './saved';

const PORTS_PER_VM = 40;

type Options = {
  profile: string;
  owners: () => Promise<PortRange | undefined>;
  vms: typeof listVms;
};

// oxlint-disable-next-line visor/comments -- devvm opens a VM's ports here at the same numbers, and this computer's own dev servers take theirs from the bottom of the range
export const createVmPorts = ({ profile, owners, vms }: Options) => {
  const path = vmPortsPath(profile);

  const existing = async (saved: [string, PortRange][]) => {
    const names = new Set((await vms(undefined, { whole: true })).map(({ name }) => name));

    return saved.filter(([name]) => names.has(name));
  };

  const give = async (vm: string) => {
    const saved = await readSaved(path, PortRangeSchema);
    const known = saved.find(([name]) => name === vm)?.[1];

    if (known) return known;

    const kept = await existing(saved).catch(() => saved);
    const { min, max: top } = (await owners()) ?? MANAGED_PORTS;
    let max = top;

    while (kept.some(([, taken]) => taken.min <= max && taken.max > max - PORTS_PER_VM)) {
      max -= PORTS_PER_VM;
    }

    if (max < min) {
      throw new RequestError(
        'unavailable',
        'Every port for dev servers in VMs is taken. Remove a VM you don’t need, or widen the port range in Settings.',
      );
    }

    const range = { min: Math.max(min, max - PORTS_PER_VM + 1), max };

    await writeSaved(path, Object.fromEntries([...kept, [vm, range]]));

    return range;
  };

  let working: Promise<unknown> = Promise.resolve();

  const inTurn = <T>(work: () => Promise<T>) => {
    const done = working.then(work);

    working = done.catch(() => undefined);

    return done;
  };

  return {
    portsOf: (vm: string) => inTurn(() => give(vm)),
    forgetGone: () =>
      inTurn(async () => {
        const saved = await readSaved(path, PortRangeSchema);
        const kept = await existing(saved);

        if (kept.length < saved.length) await writeSaved(path, Object.fromEntries(kept));
      }),
  };
};

export type VmPorts = ReturnType<typeof createVmPorts>['portsOf'];
