import type { ConversationId, Tx } from '@earendil-works/pi-durable';

import { withArchiveMark } from '~/server/archive/archive';
import { readTicketStates } from '~/server/conversations/tickets';
import { BoardDoc, ticketId } from '~/server/workflow/documents';

/**
 * The conversations with these keys that the board still has, as the dashboard reads them: each
 * archived only while its mark holds, so one that came back to life counts as going again. Read
 * inside a commit and used there.
 */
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
