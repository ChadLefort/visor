import { setImmediate as nextTurn } from 'node:timers/promises';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, Harness, Tx } from '@earendil-works/pi-durable';
import type { Ticket, TicketState } from '@visor/shared/chats/ticket';
import type { WorkflowOf } from '@visor/shared/workflow/workflow-config';

import { readArchivedTickets, readArchiveMarks } from '~/server/archive/archive';
import { readTickets, readTicketStates } from '~/server/conversations/tickets';
import { readSnoozedTickets } from '~/server/notices/cleared';
import type { ConversationReuse } from '~/server/runtime/commits';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { BoardDoc, ticketId } from '~/server/workflow/documents';

const context = BACKGROUND_CONTEXT;

export const ownerView = async <Item extends TicketState>(
  tx: Tx,
  root: ConversationId,
  tickets: Item[],
) => readArchivedTickets(tx, root, await readSnoozedTickets(tx, root, tickets));

export const readBoardKeys = async (harness: Harness, root: Conversation) =>
  new Set(Object.keys((await harness.snapshot(BoardDoc, root.id, context))?.tickets ?? {}));

export const readBoard = async (harness: Harness, root: Conversation, workflowOf: WorkflowOf) => {
  const board = await harness.snapshot(BoardDoc, root.id, context);

  const items = await harness.commit(async (tx) => {
    return ownerView(tx, root.id, await readTickets(tx, board?.tickets ?? {}, workflowOf));
  }, context);

  return { board, items };
};

/**
 * What a dashboard read keeps for the next: open tickets, and the archived conversations it has
 * checked, each as it read it. An archived conversation is read again only after a commit to it,
 * since nothing about it can change without one; a backend that starts again has checked none, so
 * its first read checks every one.
 */
export type DashboardReuse = {
  open: ConversationReuse<Ticket>;
  archived: ConversationReuse<Ticket>;
};

const CHECKED_AT_ONCE = 20;

type BoardIds = Record<string, ConversationId>;

const readRows = async (
  tx: Tx,
  root: ConversationId,
  ids: BoardIds,
  workflowOf: WorkflowOf,
  reuse: DashboardReuse,
) => {
  const tickets = await ownerView(tx, root, await readTickets(tx, ids, workflowOf, reuse.open));

  for (const ticket of tickets) {
    const id = ids[ticket.key];

    if (id && ticket.archivedAt && ticket.status !== 'running') reuse.archived.set(id, ticket);
  }

  return tickets;
};

const checkArchived = async (
  harness: Harness,
  root: ConversationId,
  tickets: BoardIds,
  workflowOf: WorkflowOf,
  reuse: DashboardReuse,
) => {
  const marked = await harness.commit(
    (tx) => readArchiveMarks(tx, root).then(Object.keys),
    context,
  );

  const unchecked = marked.flatMap((key) => {
    const id = tickets[key];

    return id && !reuse.archived.get(id) ? [[key, id] as const] : [];
  });

  for (let at = 0; at + CHECKED_AT_ONCE < unchecked.length; at += CHECKED_AT_ONCE) {
    await harness.commit(async (tx) => {
      const batch = unchecked
        .slice(at, at + CHECKED_AT_ONCE)
        .filter(([, id]) => !reuse.archived.get(id));

      await readRows(tx, root, Object.fromEntries(batch), workflowOf, reuse);
    }, context);
    await nextTurn();
  }
};

export const readDashboardBoard = async (
  harness: Harness,
  root: Conversation,
  workflowOf: WorkflowOf,
  { reuse, browsing }: { reuse: DashboardReuse; browsing: (id: string) => boolean },
) => {
  const board = await harness.snapshot(BoardDoc, root.id, context);

  await checkArchived(harness, root.id, board?.tickets ?? {}, workflowOf, reuse);

  return harness.commit(async (tx) => {
    // Read once as plain keys; the marks document is large and each look into it costs.
    const marked = new Set(Object.keys(await readArchiveMarks(tx, root.id)));
    let archived = 0;
    const shown: Ticket[] = [];
    const read: BoardIds = {};

    for (const [key, id] of Object.entries(board?.tickets ?? {})) {
      const checked = marked.has(key) ? reuse.archived.get(id) : undefined;

      if (!checked) {
        read[key] = id;
        continue;
      }

      archived++;

      if (browsing(String(id))) shown.push(checked);
    }

    const tickets = await readRows(tx, root.id, read, workflowOf, reuse);

    archived += tickets.filter((ticket) => ticket.archivedAt).length;

    const items = [
      ...tickets.filter(
        (ticket) =>
          !ticket.archivedAt || ticket.status === 'running' || browsing(ticket.conversationId),
      ),
      ...shown,
    ];

    return { board, items, archived };
  }, context);
};

export const ownerTickets = async ({ root, context }: FeatureContext, keys: string[]) => {
  const conversation = root();

  return conversation.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, conversation.id);

    const entries = Object.fromEntries(
      keys.flatMap((key) => {
        const id = ticketId(board, key);

        return id ? [[key, id] as const] : [];
      }),
    );

    return ownerView(tx, conversation.id, await readTicketStates(tx, entries));
  }, context);
};

export const conversationState = async ({ root, context }: FeatureContext, key: string) => {
  const conversation = root();

  return conversation.commit(async (tx) => {
    const id = ticketId(await tx.doc(BoardDoc, conversation.id), key);

    if (!id) return undefined;

    const [ticket] = await ownerView(
      tx,
      conversation.id,
      await readTicketStates(tx, { [key]: id }),
    );

    if (!ticket) return undefined;

    return ticket.archivedAt ? ('archived' as const) : ('open' as const);
  }, context);
};
