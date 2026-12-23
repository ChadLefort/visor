import type { LinkedVm } from '@visor/shared/link/link';
import { listedVms } from '@visor/shared/link/vm-address';

import { createPromiseCache } from '~/server/cache/promises';
import type { listVms } from '~/server/vms/vm-cli';

import { cronsVmPath } from './paths';

const FRESH_MS = 60_000;

type Options = {
  profile: string;
  vms: typeof listVms;
  watch: () => void;
  changed: () => void;
};

export const createListedVms = ({ profile, vms, watch, changed }: Options) => {
  const reads = createPromiseCache<undefined, readonly LinkedVm[]>({
    ttlMs: FRESH_MS,
    cacheErrors: true,
  });

  let listed: readonly LinkedVm[] = [];

  const read = async () => {
    watch();

    const folders = (await vms()).map(({ folder }) => folder);
    const next = listedVms(folders.filter((folder) => folder !== cronsVmPath(profile)).toSorted());

    if (!Bun.deepEquals(next, listed)) {
      listed = next;
      changed();
    }

    return listed;
  };

  const load = (refresh = false) => reads.read(undefined, read, refresh);
  const has = (all: readonly LinkedVm[], vm: string) => all.some(({ folder }) => folder === vm);

  return {
    last: () => listed,
    refresh: () => load().catch(() => listed),
    load,
    holds: async (vm: string) => has(await load(), vm) || has(await load(true), vm),
  };
};

export type ListedVms = ReturnType<typeof createListedVms>;
