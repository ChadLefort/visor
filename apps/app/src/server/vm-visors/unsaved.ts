import type { Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import * as z from 'zod/mini';

import { lossIn, UnsavedSchema } from '~/server/repositories/unsaved';

import { answerOf } from './answers';
import type { Guest } from './guest';
import { GUEST_UNSAVED_PATH } from './guest-route';

type Checking = {
  folder: string;
  chats: readonly Pick<Ticket, 'workspace'>[];
  leavesCopy: boolean;
};

export const refuseUnsaved = async (
  guest: Pick<Guest, 'request'>,
  { folder, chats, leavesCopy }: Checking,
) => {
  const directories = [
    ...new Set(chats.flatMap(({ workspace }) => (workspace ? [pathInVm(workspace)] : []))),
  ];

  const unsaved = await guest
    .request(GUEST_UNSAVED_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder, directories }),
    })
    .then(answerOf)
    .then((answer) => z.parse(z.array(UnsavedSchema), answer))
    .catch((error: unknown) => {
      throw new RequestError(
        'unavailable',
        `${error instanceof RequestError ? error.message : 'The VM’s Visor didn’t answer.'} So Visor couldn’t look for unsaved work in the VM, and the VM stays. To delete it anyway, run devvm rm in ${folder}.`,
        { cause: error },
      );
    });

  for (const each of unsaved) {
    // oxlint-disable-next-line visor/comments -- devvm rm knows which of a copy's changes came from this computer, and worktrees have none
    const lost = leavesCopy && each.main && vmHolds(folder, each.path) ? undefined : lossIn(each);

    if (lost) throw new RequestError('invalid-request', lost);
  }
};
