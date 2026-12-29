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
  const removed = new Set<string>();

  const keep = (folders: readonly string[]) => {
    const changes = !known || [...known].some((folder) => !folders.includes(folder));
    const next = listedVms(folders.filter((folder) => folder !== cronsVmPath(profile)).toSorted());

    known = new Set(folders);

    for (const folder of folders) removed.delete(folder);

    if (!changes && Bun.deepEquals(next, listed)) return;

    listed = next;
    changed();
  };

  const readAgain = () => {
    watch();

    const reading: Promise<void> = vms().then(
      (found) => {
        if (latest !== reading) return latest;

        keep(found.map(({ folder }) => folder));

        return undefined;
      },
      (error: unknown) => {
        if (latest === reading) latest = undefined;

        throw error;
      },
    );

    latest = reading;

    return reading;
  };

  const load = async () => {
    if (known) watch();
    else await (latest ?? readAgain()).catch(() => {});
  };

  const settled = () => latest?.catch(() => {}) ?? load();
  const has = (vm: string) => listed.some(({ folder }) => folder === vm);

  const isMissing = async (vm: string) => {
    await settled();

    return known !== undefined && !known.has(vm);
  };

  return {
    last: () => listed,
    load,
    readAgain,
    isNew: (vm: string) => known !== undefined && (!known.has(vm) || removed.has(vm)),
    holds: async (vm: string) => {
      if (!has(vm)) await readAgain();

      return has(vm);
    },
    remove: (vm: string) => void removed.add(vm),
    lacks: (vm: string) => known !== undefined && !known.has(vm),
    isMissing,
    isStillMissing: async (vm: string) => {
      if (!(await isMissing(vm))) return false;

      return readAgain().then(
        () => isMissing(vm),
        () => false,
      );
    },
    isGone: async (vm: string) => removed.has(vm) && (await isMissing(vm)),
  };
};

export type ListedVms = ReturnType<typeof createListedVms>;
