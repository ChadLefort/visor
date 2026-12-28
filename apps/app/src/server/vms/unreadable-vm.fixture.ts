import { RequestError } from '@visor/shared/responses';
import { UNREADABLE_VM } from '@visor/shared/vms/vm-protocol';

import type { listVms } from './vm-cli';

export const unreadableVm =
  (folder: string): typeof listVms =>
  async (_signal, { folders = [] } = {}) => {
    if (!folders.includes(folder)) return [];

    throw new RequestError(
      'invalid-request',
      `${UNREADABLE_VM} devvm-shop-0a1b2c3d4e5f60. Fix the file to use the VM again.`,
    );
  };
