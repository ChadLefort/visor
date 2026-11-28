import { type ConversationId, defineDoc, type Tx } from '@earendil-works/pi-durable';
import { type CompletionView, CompletionViewSchema } from '@visor/shared/completion-views';
import type { NeedDismissal } from '@visor/shared/needs-you-dismissals';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import {
  activeSnooze,
  type ConversationSnooze,
  conversationSnooze,
  parseSnoozeRequest,
  type SnoozeRequest,
} from '@visor/shared/snooze';
import type { TicketState } from '@visor/shared/types';
import * as z from 'zod';

import { clearMissed } from '~/server/chats/surface-replies';
import { readTicketState } from '~/server/conversations/tickets';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { GoneDismissal } from '~/server/notices/dismissal-sync';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { BoardDoc, ticketId } from '~/server/workflow/documents';

/** Notices the owner cleared. A ticket that needs them again gets a new notice id and shows. */
export const ClearedNoticesDoc = defineDoc<{
  ids: string[];
  /** Needs you rows dismissed or not to be suggested, on every device. */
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

    if (!id) throw new WorkflowControlError('stale', 'Conversation not found.');

    const ticket = await readTicketState(tx, id);
    const doc = await tx.doc(ClearedNoticesDoc, conversation.id);

    // A delayed view of an older answer must never acknowledge its replacement.
    if (ticket.completion?.id !== view.completion) return { ...view, viewed: false };

    const live = new Set(Object.values(board.tickets).map(String));

    doc.viewed = Object.fromEntries(
      Object.entries(doc.viewed ?? {}).filter(([key]) => live.has(key)),
    );
    doc.viewed[String(id)] = view.completion;
    // Seen here, so a reply that never reached the owner on Discord or a speaker is read too.
    await clearMissed(tx, conversation.id, view.key);

    return { ...view, viewed: true };
  }, context);
};

export const parseSnooze = (input: unknown) => {
  const request = parseSnoozeRequest(input);

  if (!request)
    throw new WorkflowControlError(
      'invalid-request',
      'Choose a conversation and a future snooze time.',
    );

  return request;
};

/**
 * Snoozes a conversation or wakes it, and answers with `snoozedUntil` as the dashboard shows it, so
 * the page can show the change without reading the dashboard again.
 */
export const snoozeConversation = async (
  { root, context }: FeatureContext,
  request: SnoozeRequest,
): Promise<{ key: string; snoozedUntil?: string }> => {
  const conversation = root();

  return conversation.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, conversation.id);
    const id = ticketId(board, request.key);

    if (!id) throw new WorkflowControlError('stale', 'Conversation not found.');

    const ticket = await readTicketState(tx, id);
    const doc = await tx.doc(ClearedNoticesDoc, conversation.id);

    if (request.seconds === null) {
      delete doc.snoozed?.[String(id)];

      return { key: request.key };
    }

    const now = Date.now();
    const seconds = (Date.parse(request.until) - now) / 1000;

    if (seconds <= 0) {
      throw new WorkflowControlError('invalid-request', 'Choose a future snooze time.');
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

/** Whether a conversation is snoozed at `now`, for checks outside a board read. */
export const readActiveSnoozes = async (
  { harness, root, context }: FeatureContext,
  now: number,
) => {
  const snoozed = (await harness().snapshot(ClearedNoticesDoc, root().id, context))?.snoozed ?? {};

  return (ticket: TicketState) => activeSnooze(ticket, snoozed[ticket.conversationId], now);
};

export const readClearedNotices = async ({ harness, root, context }: FeatureContext) => [
  ...((await harness().snapshot(ClearedNoticesDoc, root().id, context))?.ids ?? []),
];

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

  await root.commit(async (tx) => {
    const doc = await tx.doc(ClearedNoticesDoc, root.id);

    doc.ids = [...new Set([...doc.ids, ...ids])].filter((id) => live.has(id));
  }, options.context);

  return readClearedNotices(options);
};
