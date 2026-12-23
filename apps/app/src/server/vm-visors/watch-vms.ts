import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { isMissing } from '@visor/shared/fs-errors';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';

const logger = getLogger(['visor', 'vm-visors']);

// oxlint-disable-next-line visor/comments -- devvm writes its SSH config again each time one of its VMs starts or stops
/** Calls `changed` when a VM starts or stops, also one that a person started in a terminal. */
export const createVmWatch = (changed: () => void) => {
  const path = devvmSshConfig();
  let watcher: FSWatcher | undefined;
  let missed = false;

  const failed = (error: unknown) => {
    watcher?.close();
    watcher = undefined;

    if (!missed && !isMissing(error)) {
      logger.warning('Visor won’t notice VMs that are started outside it: {error}', { error });
    }

    missed = true;
  };

  return {
    start: () => {
      if (watcher) return;

      try {
        watcher = watch(dirname(path), { persistent: false }, (_event, name) => {
          if (name === basename(path)) changed();
        }).on('error', failed);
      } catch (error) {
        failed(error);

        return;
      }

      if (!missed) return;

      missed = false;
      changed();
    },
    close: () => watcher?.close(),
  };
};
