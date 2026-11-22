import { isArchived } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { priorityItems } from '@visor/shared/priority';
import { needsOwner, type Ticket } from '@visor/shared/types';
import type { ViewId } from '@visor/shared/views';

import {
  type LinkedOrchestratorRow,
  runsUnder,
  runsUnderLinked,
  sidebarRows,
} from '@/web/orchestration/fold';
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

const withoutRuns = <T extends { key: string }>(items: T[], folded: ReadonlySet<string>) =>
  items.filter((item) => !folded.has(item.key));

/**
 * What a view's sidebar lists, and what its own list leaves out. A run folds under its
 * orchestrator's row wherever this view shows one, and has no row of its own there.
 */
export const sidebarItems = (
  dashboard: Dashboard,
  view?: ViewId,
  linked: readonly LinkedOrchestratorRow[] = [],
  /** The conversations Needs you lists, which leave the other lists; every waiting one when unset. */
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

  // An archived conversation the dashboard still has, while it runs, stays out of every list.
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
