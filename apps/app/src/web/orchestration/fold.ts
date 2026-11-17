import { isArchived } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import type { ViewId } from '@visor/shared/views';

type Listed = {
  key?: string;
  archivedAt?: string;
  runOf?: { key: string; instance?: { url: string } };
};

/**
 * The runs that fold under an orchestrator's row where `shown` has one, and so have no row of
 * their own there. A run whose orchestrator has no row in that list, or is archived, keeps its own.
 */
export const runsUnder = (items: readonly Listed[], shown: ReadonlySet<string>) =>
  new Set(
    items.flatMap((item) =>
      item.key && item.runOf && !isArchived(item) && shown.has(item.runOf.key) ? [item.key] : [],
    ),
  );

// The list each sidebar view shows besides Needs you, Working, Pinned and Snoozed.
const OWN_LISTS: Partial<Record<ViewId, (dashboard: Dashboard) => readonly Ticket[]>> = {
  chat: (dashboard) => (dashboard.chats ?? []).filter((chat) => !chat.repository),
  projects: (dashboard) => (dashboard.chats ?? []).filter((chat) => chat.repository),
  conversation: (dashboard) => dashboard.tickets,
  board: (dashboard) => dashboard.tickets,
};

/**
 * The conversations a view's sidebar gives a row: those `shown` above its own list, and that list's,
 * so a run folds only under a row that's really there.
 */
export const sidebarRows = (dashboard: Dashboard, view: ViewId | undefined, shown: string[]) => {
  const own = (view && OWN_LISTS[view]?.(dashboard)) ?? [];

  return new Set(
    [...conversationsOf(dashboard).filter((item) => shown.includes(item.key)), ...own]
      .filter((item) => !isArchived(item))
      .map((item) => item.key),
  );
};

type LinkedRow = { key: string; instance: { url: string }; runs?: readonly unknown[] };

/**
 * `items` without the runs whose orchestrator on another instance has a row in the same list,
 * `linked`, which folds them under it.
 */
export const withoutLinkedRuns = <T extends Listed>(items: T[], linked: readonly LinkedRow[]) =>
  items.filter(
    ({ runOf }) =>
      !linked.some(
        (row) =>
          row.key === runOf?.key && row.instance.url === runOf.instance?.url && row.runs?.length,
      ),
  );

/** The dashboard's chats that show rows of their own, for a page that lists them all. */
export const chatsWithoutRuns = (dashboard: Dashboard | undefined) => {
  const chats = dashboard?.chats ?? [];

  const folded = runsUnder(
    chats,
    new Set(chats.filter((chat) => !isArchived(chat)).map((chat) => chat.key)),
  );

  return chats.filter((chat) => !folded.has(chat.key));
};

/** An orchestrator's runs that fold under its row, the first started first. */
export const runsOf = (dashboard: Dashboard, key: string): Ticket[] =>
  conversationsOf(dashboard)
    .filter((item) => item.runOf?.key === key && !isArchived(item))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/**
 * Search results with each run a search found swapped for its orchestrator, once, since a run
 * shows only under it.
 */
export const withOrchestrators = (found: readonly Ticket[], all: readonly Ticket[]) => {
  const byKey = new Map(all.filter((item) => !isArchived(item)).map((item) => [item.key, item]));

  const rows = found.flatMap((item) => {
    const orchestrator = item.runOf && byKey.get(item.runOf.key);

    return orchestrator ? [orchestrator] : [item];
  });

  return rows.filter((item, index) => rows.indexOf(item) === index);
};

type FoldState = {
  /** What the owner last chose for this orchestrator's runs, if they chose. */
  chosen?: boolean;
  orchestrator: Pick<Ticket, 'runsWaiting'>;
  runs: readonly Pick<Ticket, 'key'>[];
  /** The open conversation, by key. */
  open: string;
};

/**
 * Whether an orchestrator's runs show under it: as the owner last left them, else unfolded while
 * one needs the owner or is the open conversation.
 */
export const runsUnfolded = ({ chosen, orchestrator, runs, open }: FoldState) =>
  chosen ?? (Boolean(orchestrator.runsWaiting?.length) || runs.some((run) => run.key === open));
