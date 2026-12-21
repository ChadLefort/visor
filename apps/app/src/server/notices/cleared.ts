import { defineDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import type { Ticket, TicketState } from '@visor/shared/chats/ticket';
import { CompletionViewSchema, withCompletionView } from '@visor/shared/home/completion-views';
import type { CompletionView } from '@visor/shared/home/completion-views';
import { activeDismissals } from '@visor/shared/needs-you/needs-you-dismissals';
import type { NeedDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import {
  activeSnooze,
  conversationSnooze,
  parseSnoozeRequest,
} from '@visor/shared/notifications/snooze';
import type { ConversationSnooze, SnoozeRequest } from '@visor/shared/notifications/snooze';
import { parseRequest, RequestError } from '@visor/shared/responses';
import * as z from 'zod';

import { clearMissed } from '~/server/chats/surface-replies';
import { readTicketState } from '~/server/conversations/tickets';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { GoneDismissal } from '~/server/notices/dismissal-sync';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { BoardDoc, ticketId } from '~/server/workflow/documents';

export const ClearedNoticesDoc = defineDoc<{
  ids: string[];
  needs?: NeedDismissal[];
  /** Dismissals taken back, by `dismissalId`, so a linked instance's older copy can't return. */
  gone?: Record<string, GoneDismissal>;
  trackingSince?: string;
  viewed?: Record<string, string>;
  snoozed?: Record<string, ConversationSnooze>;
}>({
  kind: 'durable.cleared-notices',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ ids: [] }),
});

// Start before recovery resumes, so old answers stay out and recovered completions still appear.
export const startNoticeTracking = async (tx: Tx, root: ConversationId) => {
  (await tx.doc(ClearedNoticesDoc, root)).trackingSince ??= new Date().toISOString();
};

export const readCompletionViews = async ({ harness, root, context }: FeatureContext) => {
  const doc = await harness().snapshot(ClearedNoticesDoc, root().id, context);

  return { trackingSince: doc?.trackingSince, viewed: { ...doc?.viewed } };
};

export const withCompletionViewIn = async (tx: Tx, root: ConversationId, ticket: Ticket) => {
  const doc = await tx.doc(ClearedNoticesDoc, root);

  return withCompletionView(ticket, {
    trackingSince: doc.trackingSince,
    viewed: { ...doc.viewed },
  });
};

export const parseCompletionView = (input: unknown) =>
  parseRequest(CompletionViewSchema, input, 'Provide the finished response to mark viewed.');

export const markCompletionViewed = async (
  { root, context }: FeatureContext,
  view: CompletionView,
) => {
  const conversation = root();

  return conversation.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, conversation.id);
    const id = ticketId(board, view.key);

    if (!id) throw new RequestError('stale', 'Conversation not found.');

    const ticket = await readTicketState(tx, id);
    const doc = await tx.doc(ClearedNoticesDoc, conversation.id);

    // A delayed view of an older answer must never acknowledge its replacement.
    if (ticket.completion?.id !== view.completion) return { ...view, viewed: false };

    // Seen here, so a reply that never reached the owner on Discord or a speaker is read too.
    await clearMissed(tx, conversation.id, view.key);

    if (doc.viewed?.[String(id)] === view.completion) return { ...view, viewed: true };

    const live = new Set(Object.values(board.tickets).map(String));

    doc.viewed = Object.fromEntries(
      Object.entries(doc.viewed ?? {}).filter(([key]) => live.has(key)),
    );
    doc.viewed[String(id)] = view.completion;

    return { ...view, viewed: true };
  }, context);
};

export const parseSnooze = (input: unknown) => {
  const request = parseSnoozeRequest(input);

  if (!request) {
    throw new RequestError('invalid-request', 'Choose a conversation and a future snooze time.');
  }

  return request;
};

export const snoozeConversation = async (
  { root, context }: FeatureContext,
  request: SnoozeRequest,
): Promise<{ key: string; snoozedUntil?: string }> => {
  const conversation = root();

  return conversation.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, conversation.id);
    const id = ticketId(board, request.key);

    if (!id) throw new RequestError('stale', 'Conversation not found.');

    const ticket = await readTicketState(tx, id);
    const doc = await tx.doc(ClearedNoticesDoc, conversation.id);

    if (request.seconds === null) {
      delete doc.snoozed?.[String(id)];

      return { key: request.key };
    }

    const now = Date.now();
    const seconds = (Date.parse(request.until) - now) / 1000;

    if (seconds <= 0) {
      throw new RequestError('invalid-request', 'Choose a future snooze time.');
    }

    const snooze = conversationSnooze(ticket, seconds, now);

    doc.snoozed ??= {};
    doc.snoozed[String(id)] = snooze;

    return { key: request.key, snoozedUntil: snooze.until };
  }, context);
};

// Prune broken snoozes as part of reading the board, so resolved attention cannot hide them again.
export const readSnoozedTickets = async <Item extends TicketState>(
  tx: Tx,
  root: ConversationId,
  tickets: Item[],
  now = Date.now(),
) => {
  const doc = await tx.doc(ClearedNoticesDoc, root);

  if (!doc.snoozed || !Object.keys(doc.snoozed).length) return tickets;

  // The caller's ticket snapshot may predate a newly admitted conversation.
  const board = await tx.doc(BoardDoc, root);
  const live = new Set(Object.values(board.tickets).map(String));

  for (const id of Object.keys(doc.snoozed)) {
    if (!live.has(id)) delete doc.snoozed[id];
  }

  return tickets.map((ticket) => {
    const snooze = doc.snoozed?.[ticket.conversationId];

    if (!activeSnooze(ticket, snooze, now)) {
      delete doc.snoozed?.[ticket.conversationId];

      return ticket;
    }

    return { ...ticket, snoozedUntil: snooze?.until };
  });
};

export const readActiveSnoozes = async (
  { harness, root, context }: FeatureContext,
  now: number,
) => {
  const snoozed = (await harness().snapshot(ClearedNoticesDoc, root().id, context))?.snoozed ?? {};

  return (ticket: TicketState) => activeSnooze(ticket, snoozed[ticket.conversationId], now);
};

export const readNoticeState = async (
  { harness, root, context }: FeatureContext,
  now = Date.now(),
) => {
  const doc = await harness().snapshot(ClearedNoticesDoc, root().id, context);

  return {
    clearedNotices: [...(doc?.ids ?? [])],
    needDismissals: activeDismissals(doc?.needs, now),
    completionViews: { trackingSince: doc?.trackingSince, viewed: { ...doc?.viewed } },
  };
};

const ClearNoticesSchema = z.object({ ids: z.array(z.string().max(300)).max(1000) });

export const parseClearNotices = (input: unknown) =>
  parseRequest(ClearNoticesSchema, input, 'Provide the notices to clear.');

/**
 * Clears notices on every device and returns the cleared ids. Only notices that still exist are
 * kept, like pins, so the list stays as short as the notices there are.
 */
export const clearNotices = async (
  options: FeatureContext & { live: () => Promise<ReadonlySet<string>> },
  { ids }: { ids: string[] },
) => {
  const live = await options.live();
  const root = options.root();

  return root.commit(async (tx) => {
    const doc = await tx.doc(ClearedNoticesDoc, root.id);
    const cleared = [...new Set([...doc.ids, ...ids])].filter((id) => live.has(id));

    doc.ids = cleared;

    return [...cleared];
  }, options.context);
};
