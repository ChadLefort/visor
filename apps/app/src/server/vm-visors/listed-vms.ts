import type { LinkedVm } from '@visor/shared/link/link';
import { listedVms } from '@visor/shared/link/vm-address';

import type { listVms } from '~/server/vms/vm-cli';

import { cronsVmPath } from './paths';

type Options = {
  profile: string;
  vms: typeof listVms;
  watch: () => void;
  changed: () => void;
};

export const createListedVms = ({ profile, vms, watch, changed }: Options) => {
  let known: ReadonlySet<string> | undefined;
  let listed: readonly LinkedVm[] = [];
  let latest: Promise<void> | undefined;

  const keep = (folders: readonly string[]) => {
    const next = listedVms(folders.filter((folder) => folder !== cronsVmPath(profile)).toSorted());

    known = new Set(folders);

    if (Bun.deepEquals(next, listed)) return;

    listed = next;
    changed();
  };

  const readAgain = () => {
    const reading: Promise<void> = vms().then((found) => {
      if (latest !== reading) return latest;

      keep(found.map(({ folder }) => folder));

      return undefined;
    });

    watch();
    latest = reading;

    return reading;
  };

  const settled = () => (latest ?? readAgain()).catch(() => {});
  const load = async () => (known ? undefined : settled());
  const has = (vm: string) => listed.some(({ folder }) => folder === vm);

  return {
    last: () => listed,
    load,
    readAgain,
    isNew: (vm: string) => known !== undefined && !known.has(vm),
    holds: async (vm: string) => {
      await load();

      if (!has(vm)) await readAgain();

      return has(vm);
    },
    isGone: async (vm: string) => {
      await settled();

      return known !== undefined && !known.has(vm);
    },
  };
};

export type ListedVms = ReturnType<typeof createListedVms>;
