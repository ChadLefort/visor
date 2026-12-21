import { join } from 'node:path';

import { RequestError } from '@visor/shared/responses';

import type { Vms } from './route';
import { actOnVm, createVm, listVms } from './vm-cli';

export const createVms = (profile: string): Vms => ({
  list: listVms,
  create: ({ name, network }) => createVm(join(profile, 'vms', name), network),
  act: async (action, folder) => {
    if (!(await listVms()).some((vm) => vm.folder === folder)) {
      throw new RequestError('not-found', `No VM belongs to ${folder}.`);
    }

    return actOnVm(action, folder);
  },
});
