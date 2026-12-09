import * as z from 'zod/mini';

import { isArchived } from '../chats/archive';
import { needsOwner, TICKET_KINDS, TicketSchema } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { conversationsOf } from '../home/dashboard';
import { LinkedItemSchema, LinkMemberSchema } from '../link/link';
import type { LinkedItem, LinkedNow } from '../link/link';
import { isSnoozed } from '../notifications/notices';

export const RemoteItemSchema = z.extend(LinkedItemSchema, {
  instance: LinkMemberSchema,
  runsWaiting: TicketSchema.shape.runsWaiting,
});

export type RemoteItem = z.infer<typeof RemoteItemSchema>;

const runsWaiting = ({ runs }: LinkedItem): Pick<Ticket, 'runsWaiting'> => {
  const waiting = (runs ?? []).flatMap(({ key, title, state, waiting: kind, instance }) =>
    state === 'waiting'
      ? [{ key, summary: title, kind: kind ?? 'question', ...(instance ? { instance } : {}) }]
      : [],
  );

  return waiting.length ? { runsWaiting: waiting } : {};
};

export const linkedPlace = (item: RemoteItem) => item.remoteWaiting?.instance ?? item.instance;

export const remoteItems = (now: LinkedNow) =>
  now.flatMap(({ instance, items }) =>
    items.map((item): RemoteItem => ({ ...item, instance, ...runsWaiting(item) })),
  );

const KIND_ORDER = Object.keys(TICKET_KINDS);

type Ranked = Pick<Ticket, 'updatedAt'> & { kind?: Ticket['kind']; key?: string };

// Rows stamped in the same moment keep one order: staged work before chats, then by key. Linked
// items without a kind are staged work.
const sameTime = (a: Ranked, b: Ranked) =>
  KIND_ORDER.indexOf(a.kind ?? 'coding') - KIND_ORDER.indexOf(b.kind ?? 'coding') ||
  (a.key ?? '').localeCompare(b.key ?? '');

export const priorityItems = <
  T extends Pick<Ticket, 'status' | 'unseenCompletion' | 'snoozedUntil'> &
    Ranked & { archivedAt?: string },
>(
  dashboard: {
    tickets: T[];
    chats?: T[];
  },
  now = Date.now(),
) => {
  const all = conversationsOf(dashboard).filter((item) => !isArchived(item));
  const items = all.filter((item) => !isSnoozed(item, now));

  return {
    snoozed: all
      .filter((item) => isSnoozed(item, now))
      .sort((a, b) => (a.snoozedUntil ?? '').localeCompare(b.snoozedUntil ?? '')),
    waiting: items
      .filter(needsOwner)
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || sameTime(a, b)),
    working: items
      .filter((item) => item.status === 'running' && !needsOwner(item))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || sameTime(a, b)),
  };
};
