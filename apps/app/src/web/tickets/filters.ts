import { isArchived } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { isSnoozed } from '@visor/shared/notices';
import { needsOwner, type Ticket, TICKET_KINDS } from '@visor/shared/types';

import { foldedRuns, foldsUnder, listedKeys } from '@/web/orchestration/fold';
import type { FilterDef } from '@/web/shared/filters/filters';

export const TICKET_FILTERS: FilterDef<Ticket>[] = [
  // What the bell counts too: waiting means the agent went quiet without reporting.
  {
    id: 'attention',
    label: 'Needs you',
    group: 'Status',
    test: (ticket) => needsOwner(ticket),
  },
  {
    id: 'working',
    label: 'Working',
    group: 'Status',
    test: (ticket) => ticket.status === 'running',
  },
  { id: 'done', label: 'Done', group: 'Status', test: (ticket) => ticket.status === 'completed' },
  { id: 'jira', label: 'Jira', group: 'Source', test: (ticket) => ticket.source === 'jira' },
  { id: 'local', label: 'Local', group: 'Source', test: (ticket) => ticket.source === 'local' },
];

const KIND_ORDER = Object.keys(TICKET_KINDS);

type Ranked = Pick<Ticket, 'updatedAt'> & { kind?: Ticket['kind']; key?: string };

// Rows stamped in the same moment keep one order: staged work before chats, then by key. Linked
// items without a kind are staged work.
const sameTime = (a: Ranked, b: Ranked) =>
  KIND_ORDER.indexOf(a.kind ?? 'coding') - KIND_ORDER.indexOf(b.kind ?? 'coding') ||
  (a.key ?? '').localeCompare(b.key ?? '');

/**
 * What needs the owner, longest waiting first, then what's working, newest first. Archived
 * conversations are left to their own list, which reads them a page at a time, and runs to the
 * rows of the conversations that started them.
 */
export const priorityItems = <
  T extends Pick<Ticket, 'status' | 'unseenCompletion' | 'snoozedUntil'> &
    Ranked & { archivedAt?: string; runOf?: Ticket['runOf'] },
>(
  dashboard: {
    tickets: T[];
    chats?: T[];
  },
  now = Date.now(),
) => {
  const conversations = conversationsOf(dashboard);
  const listed = listedKeys(conversations);

  const all = conversations.filter((item) => !isArchived(item) && !foldsUnder(item, listed));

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

export const sidebarItems = (dashboard: Dashboard) => {
  const priority = priorityItems(dashboard);
  const conversations = conversationsOf(dashboard);
  const listed = new Set(conversations.map((item) => item.key));

  // An archived conversation the dashboard still has, while it runs, stays out of every list, and
  // a run shows under the row of the conversation that started it.
  const claimed = new Set([
    ...[...priority.waiting, ...priority.working, ...priority.snoozed].map((item) => item.key),
    ...conversations.filter(isArchived).map((item) => item.key),
    ...foldedRuns(conversations),
  ]);

  // A pinned conversation that's archived lives in Archived, as the dashboard doesn't list it.
  const pins = (dashboard.pins ?? []).filter(
    (pin) => pin.kind === 'project' || (listed.has(pin.key) && !claimed.has(pin.key)),
  );

  const excluded = new Set([
    ...claimed,
    ...pins.flatMap((pin) => (pin.kind === 'item' ? [pin.key] : [])),
  ]);

  return { priority, pins, excluded };
};
