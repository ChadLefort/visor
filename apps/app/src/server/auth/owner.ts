import { WorkflowControlError } from '@visor/shared/responses';

import type { OwnerPrincipal } from './principal';

export const ownerOf = (
  options: { owner?: OwnerPrincipal },
  message: string,
  owner = options.owner,
) => {
  if (!owner) throw new WorkflowControlError('invalid-request', message);

  return owner;
};
