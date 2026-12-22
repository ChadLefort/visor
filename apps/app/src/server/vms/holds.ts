import { RequestError } from '@visor/shared/responses';
import { vmHolds } from '@visor/shared/vms/vm-holds';

export const requireVmHolds = (vm: string, folder: string) => {
  if (!vmHolds(vm, folder)) {
    throw new RequestError(
      'invalid-request',
      `The VM for ${vm} can't see ${folder}. Pick a VM whose folder holds it.`,
    );
  }
};
