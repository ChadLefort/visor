import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
  type Conversation,
  type ConversationId,
  Harness,
  type Tx,
} from '@earendil-works/pi-durable';
import { isChat, type Ticket, type TicketState } from '@visor/shared/types';
import type { WorkflowOf } from '@visor/shared/workflow-config';

import { readArchivedTickets, readArchiveMarks } from '@/server/archive/archive';
import { readTickets, readTicketStates } from '@/server/conversations/tickets';
import { readSnoozedTickets } from '@/server/notices/cleared';
import { type ConversationReuse } from '@/server/runtime/commits';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { BoardDoc, ticketId } from '@/server/workflow/documents';

const context = BACKGROUND_CONTEXT;

/**
 * Tickets as the owner sees them: snoozed and archived marked. Marks a ticket has outgrown, like a
 * snooze or an archive the ticket needs the owner past, are dropped as it reads.
 */
export const ownerView = async <Item extends TicketState>(
  tx: Tx,
  root: ConversationId,
  tickets: Item[],
) => readArchivedTickets(tx, root, await readSnoozedTickets(tx, root, tickets));

/**
 * Which of `keys` are still on the board, archived or not, as last committed. Opening the profile
 * makes its board, so a key it doesn't have is one this profile doesn't know.
 */
export const existingKeys = async (harness: Harness, root: Conversation, keys: string[]) => {
  const board = await harness.snapshot(BoardDoc, root.id, context);

  return keys.filter((key) => ticketId(board, key) !== undefined);
};

/** The key of every ticket and chat on the board, archived ones included. */
export const readBoardKeys = async (harness: Harness, root: Conversation) =>
  new Set(Object.keys((await harness.snapshot(BoardDoc, root.id, context))?.tickets ?? {}));

/** Every ticket and chat on the board, archived ones too, its stages named by its workflow. */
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

const tally = (counts: { chats: number; tickets: number }, chat: boolean) => {
  if (chat) counts.chats++;
  else counts.tickets++;
};

/**
 * The board as the dashboard shows it: open tickets and chats, and archived ones only while they
 * run, so a reply that brings one back is seen ending, or while `browsing` says the desktop app has
 * a browser open for one, so its pane and sign-ins stay. The rest are counted, and the keys of every
 * archived one are given for the dashboard's own marks.
 */
export const readDashboardBoard = async (
  harness: Harness,
  root: Conversation,
  workflowOf: WorkflowOf,
  { reuse, browsing }: { reuse: DashboardReuse; browsing: (id: string) => boolean },
) => {
  const board = await harness.snapshot(BoardDoc, root.id, context);

  return harness.commit(async (tx) => {
    // Read once as plain keys; the marks document is large and each look into it costs.
    const marked = new Set(Object.keys(await readArchiveMarks(tx, root.id)));
    const archived = { chats: 0, tickets: 0 };
    const archivedKeys = new Set<string>();
    const shown: Ticket[] = [];
    const read: Record<string, ConversationId> = {};

    for (const [key, id] of Object.entries(board?.tickets ?? {})) {
      const checked = marked.has(key) ? reuse.archived.get(id) : undefined;

      if (!checked) {
        read[key] = id;
        continue;
      }

      tally(archived, isChat(checked));
      archivedKeys.add(key);

      if (browsing(String(id))) shown.push(checked);
    }

    const tickets = await ownerView(
      tx,
      root.id,
      await readTickets(tx, read, workflowOf, reuse.open),
    );

    for (const ticket of tickets) {
      if (!ticket.archivedAt) continue;

      const id = read[ticket.key];

      tally(archived, isChat(ticket));
      archivedKeys.add(ticket.key);

      if (id && ticket.status !== 'running') reuse.archived.set(id, ticket);
    }

    const items = [
      ...tickets.filter(
        (ticket) =>
          !ticket.archivedAt || ticket.status === 'running' || browsing(ticket.conversationId),
      ),
      ...shown,
    ];

    return { board, items, archived, archivedKeys };
  }, context);
};

/** Some conversations as the board reads them, archived and snoozed marked; any that are gone aren't. */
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

/**
 * Whether a conversation is still out for the owner or archived, or nothing once it's gone. It
 * reads the way the board does, so a cron run that just finished clean counts as archived.
 */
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
