import { type ConversationId, defineDoc, type Harness, type Tx } from '@earendil-works/pi-durable';
import {
  type ArchiveRequest,
  ArchiveRequestSchema,
  type AutoArchiveRequest,
  AutoArchiveRequestSchema,
} from '@visor/shared/archive';
import { ticketNoticeId } from '@visor/shared/notices';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import { needsOwnerDecision, type TicketState, waitsOnOwner } from '@visor/shared/types';

import { pendingQuestion } from '@/server/chats/turn-end';
import { readTicketState } from '@/server/conversations/tickets';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { pinsDoc } from '@/server/pins/pins';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { readTranscript } from '@/server/runtime/snapshot/snapshot';
import { BoardDoc, ticketId } from '@/server/workflow/documents';

/** When it was archived, and what it needed the owner for then. */
type ArchiveMark = { at: string; state: string };

/** Archived conversations by key, like pins. Pi Durable's own conversation data stays as it is. */
const ArchivedDoc = defineDoc<{
  archived: Record<string, ArchiveMark>;
  /** The reason each conversation last archived itself for, so each reason does it once. */
  reasons: Record<string, string>;
  /**
   * Cron runs that archive once they finish with nothing for the owner. A run continuing a chat
   * holds the chat's response before it, which doesn't count.
   */
  runs: Record<string, true | string>;
}>({
  kind: 'durable.archived',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ archived: {}, reasons: {}, runs: {} }),
});

// A new answer, an error, an approval or a blocker changes this, which brings the chat back.
const ownerState = (ticket: TicketState) =>
  [
    ticket.completion?.id ?? '',
    ticket.failure?.at ?? '',
    (needsOwnerDecision(ticket) && ticketNoticeId(ticket)) || '',
  ].join(' ');

const mark = (ticket: TicketState): ArchiveMark => ({
  at: new Date().toISOString(),
  state: ownerState(ticket),
});

const readDoc = (tx: Tx, root: ConversationId) => tx.doc(ArchivedDoc, root);

type Doc = Awaited<ReturnType<typeof readDoc>>;

// The board's keys are read once as a set, since each look into a large document costs.
const forgetRemoved = (doc: Doc, board: Record<string, ConversationId>) => {
  const live = new Set(Object.keys(board));

  for (const entries of [doc.archived, doc.reasons, doc.runs]) {
    for (const key of Object.keys(entries)) {
      if (!live.has(key)) delete entries[key];
    }
  }
};

const questionPending = async (tx: Tx, id: ConversationId) => {
  const { messages } = await readTranscript(tx, id);

  return Boolean(pendingQuestion(messages.filter((message) => !message.shell)));
};

// A cron run archives once it answers with no error, approval, blocker or question, unless pinned.
const finishRun = async (
  tx: Tx,
  doc: Doc,
  ticket: TicketState,
  id: ConversationId,
  pinned: boolean,
) => {
  const decision = needsOwnerDecision(ticket);
  const before = doc.runs[ticket.key];
  const answered = ticket.completion && ticket.completion.id !== before;

  if (!answered && !ticket.failure && !decision && ticket.status !== 'stopped') return;

  delete doc.runs[ticket.key];

  if (pinned || !answered || ticket.failure || decision) return;

  if (await questionPending(tx, id)) return;

  doc.archived[ticket.key] = mark(ticket);
};

/**
 * Marks archived tickets, and as part of reading the board, brings back any that need the owner
 * again and archives cron runs that just finished cleanly.
 */
export const readArchivedTickets = async <Item extends TicketState>(
  tx: Tx,
  root: ConversationId,
  tickets: Item[],
) => {
  const doc = await readDoc(tx, root);

  if (![doc.archived, doc.reasons, doc.runs].some((entries) => Object.keys(entries).length))
    return tickets;

  // The caller's ticket snapshot may predate a newly admitted conversation.
  const board = await tx.doc(BoardDoc, root);

  forgetRemoved(doc, board.tickets);

  const { pins } = await tx.doc(pinsDoc.Doc, root);

  for (const ticket of tickets) {
    const id = ticketId(board, ticket.key);
    const pinned = pins.some((pin) => pin.kind === 'item' && pin.key === ticket.key);

    if (id && doc.runs[ticket.key]) await finishRun(tx, doc, ticket, id, pinned);
  }

  return tickets.map((ticket) => {
    const archived = doc.archived[ticket.key];

    if (!archived) return ticket;

    if (archived.state !== ownerState(ticket)) {
      delete doc.archived[ticket.key];

      return ticket;
    }

    return { ...ticket, archivedAt: archived.at };
  });
};

/** Whether the owner archived the conversation, from its mark alone. */
export const isArchived = (
  harness: Harness,
  root: ConversationId,
  key: string,
  context: Parameters<Harness['commit']>[1],
) => harness.commit(async (tx) => Boolean((await readArchiveMarks(tx, root))[key]), context);

/** When each archived conversation was archived, by key, from the marks alone. */
export const readArchiveMarks = async (tx: Tx, root: ConversationId) =>
  (await readDoc(tx, root)).archived;

/**
 * One conversation's ticket with `archivedAt` while its mark holds, for a read of that conversation
 * alone. A mark it has outgrown stays for the next board read to drop.
 */
export const withArchiveMark = async <Item extends TicketState>(
  tx: Tx,
  root: ConversationId,
  ticket: Item,
): Promise<Item> => {
  const archived = (await readArchiveMarks(tx, root))[ticket.key];

  return archived && archived.state === ownerState(ticket)
    ? { ...ticket, archivedAt: archived.at }
    : ticket;
};

export const parseArchive = (input: unknown) =>
  parseRequest(ArchiveRequestSchema, input, 'Choose a conversation to archive or bring back.');

export const parseAutoArchive = (input: unknown) =>
  parseRequest(AutoArchiveRequestSchema, input, 'Provide the conversations to archive and why.');

/**
 * Archives a conversation or brings it back, and answers with `archivedAt` as the dashboard shows
 * it, so the page can show the change without reading the dashboard again.
 */
export const setArchived = async (
  { root, context }: FeatureContext,
  { key, archived }: ArchiveRequest,
): Promise<ArchiveRequest & { archivedAt?: string }> => {
  const conversation = root();

  return conversation.commit(async (tx) => {
    const id = ticketId(await tx.doc(BoardDoc, conversation.id), key);

    if (!id) throw new WorkflowControlError('stale', 'Conversation not found.');

    const doc = await readDoc(tx, conversation.id);

    if (!archived) {
      delete doc.archived[key];

      return { key, archived };
    }

    const marked = mark(await readTicketState(tx, id));

    doc.archived[key] = marked;
    delete doc.runs[key];

    return { key, archived, archivedAt: marked.at };
  }, context);
};

/**
 * Archives conversations whose work shipped. One still working or needing the owner waits, so
 * its reason comes again later; one the owner brought back stays until a new reason.
 */
export const autoArchive = async (
  { root, context }: FeatureContext,
  { items }: AutoArchiveRequest,
) => {
  const conversation = root();

  return conversation.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, conversation.id);
    const doc = await readDoc(tx, conversation.id);
    const archived: string[] = [];

    for (const { key, reason } of items) {
      const id = ticketId(board, key);

      if (!id || doc.reasons[key] === reason) continue;

      const ticket = await readTicketState(tx, id);

      if (ticket.status === 'running' || ticket.failure || waitsOnOwner(ticket)) continue;

      if (await questionPending(tx, id)) continue;

      doc.reasons[key] = reason;

      if (doc.archived[key]) continue;

      doc.archived[key] = mark(ticket);
      archived.push(key);
    }

    return { archived };
  }, context);
};

// Made at startup, so the first board read doesn't commit it and wake every dashboard again.
export const createArchive = async (tx: Tx, root: ConversationId) => {
  await readDoc(tx, root);
};

/**
 * A cron run to archive once it finishes, unless its cron keeps finished runs visible. One that
 * `follow`s up an existing chat waits for a response after the chat's current one.
 */
export const archiveWhenFinished = async (
  { root, context }: FeatureContext,
  key: string,
  follow?: boolean,
) => {
  const conversation = root();

  await conversation.commit(async (tx) => {
    const id = follow ? ticketId(await tx.doc(BoardDoc, conversation.id), key) : undefined;
    const before = id && (await readTicketState(tx, id)).completion?.id;

    (await readDoc(tx, conversation.id)).runs[key] = before || true;
  }, context);
};
