import { RequestError } from '@visor/shared/responses';

import type { OwnerPrincipal } from './principal';

export const ownerOf = (
  options: { owner?: OwnerPrincipal },
  message: string,
  owner = options.owner,
) => {
  if (!owner) throw new RequestError('invalid-request', message);

  return owner;
};
