import { join } from 'node:path';

import type { Vms } from './route';
import { createVm, listVms } from './vm-cli';

export const createVms = (profile: string): Vms => ({
  list: listVms,
  create: ({ name, network }) => createVm(join(profile, 'vms', name), network),
});
