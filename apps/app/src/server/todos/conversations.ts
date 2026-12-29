import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/chats/ticket';

import { withArchiveMark } from '~/server/archive/archive';
import { readTicketStates } from '~/server/conversations/tickets';
import type { VmVisors } from '~/server/vm-visors/service';
import { BoardDoc, ticketId } from '~/server/workflow/documents';

export const conversationsIn = async (tx: Tx, root: ConversationId, keys: readonly string[]) => {
  const board = await tx.doc(BoardDoc, root);

  const entries = Object.fromEntries(
    keys.flatMap((key) => {
      const id = ticketId(board, key);

      return id ? [[key, id]] : [];
    }),
  );

  const states = await readTicketStates(tx, entries);

  return Promise.all(states.map((state) => withArchiveMark(tx, root, state)));
};

export const chatsInVms = async ({
  vmVisors,
}: {
  vmVisors: () => Pick<VmVisors, 'listed'>;
}): Promise<readonly Ticket[]> => {
  const { open, archived } = await vmVisors().listed();

  return [...open, ...archived];
};
