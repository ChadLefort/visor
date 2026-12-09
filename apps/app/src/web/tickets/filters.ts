import { isArchived } from '@visor/shared/chats/archive';
import { needsOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { ViewId } from '@visor/shared/navigation/views';
import { priorityItems } from '@visor/shared/needs-you/priority';

import { runsUnder, runsUnderLinked, sidebarRows } from '~/web/orchestration/fold';
import type { LinkedOrchestratorRow } from '~/web/orchestration/fold';
import type { FilterDef } from '~/web/shared/filters/filters';

export const TICKET_FILTERS: FilterDef<Ticket>[] = [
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

const withoutRuns = <T extends { key: string }>(items: T[], folded: ReadonlySet<string>) =>
  items.filter((item) => !folded.has(item.key));

export const sidebarItems = (
  dashboard: Dashboard,
  view?: ViewId,
  linked: readonly LinkedOrchestratorRow[] = [],
  needsYou?: ReadonlySet<string>,
) => {
  const all = priorityItems(dashboard);
  const conversations = conversationsOf(dashboard);
  const listed = new Set(conversations.map((item) => item.key));
  const prioritised = [...all.waiting, ...all.working, ...all.snoozed].map((item) => item.key);
  const pinned = (dashboard.pins ?? []).flatMap((pin) => (pin.kind === 'item' ? [pin.key] : []));

  const folded = new Set([
    ...runsUnder(conversations, sidebarRows(dashboard, view, [...prioritised, ...pinned])),
    ...runsUnderLinked(conversations, linked),
  ]);

  const priority = {
    waiting: withoutRuns(all.waiting, folded),
    working: withoutRuns(all.working, folded),
    snoozed: withoutRuns(all.snoozed, folded),
  };

  const listedWaiting = all.waiting.filter((item) => !needsYou || needsYou.has(item.key));

  const claimed = new Set([
    ...[...listedWaiting, ...all.working, ...all.snoozed].map((item) => item.key),
    ...conversations.filter(isArchived).map((item) => item.key),
    ...folded,
  ]);

  // A pinned conversation that's archived lives in Archived, as the dashboard doesn't list it.
  const pins = (dashboard.pins ?? []).filter(
    (pin) => pin.kind === 'project' || (listed.has(pin.key) && !claimed.has(pin.key)),
  );

  // Projects lists each project's chats whatever their status, so Needs you and Working, which
  // show the same in every view, don't take theirs out of it.
  const shared =
    view === 'projects'
      ? new Set([...priority.waiting, ...priority.working].map((item) => item.key))
      : new Set<string>();

  const excluded = new Set(
    [...claimed, ...pins.flatMap((pin) => (pin.kind === 'item' ? [pin.key] : []))].filter(
      (key) => !shared.has(key),
    ),
  );

  return { priority, pins, excluded };
};
