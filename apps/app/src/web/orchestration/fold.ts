import { isArchived } from '@visor/shared/chats/archive';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { ViewId } from '@visor/shared/navigation/views';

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

const OWN_LISTS: Partial<Record<ViewId, (dashboard: Dashboard) => readonly Ticket[]>> = {
  chat: (dashboard) => (dashboard.chats ?? []).filter((chat) => !chat.repository),
  projects: (dashboard) => (dashboard.chats ?? []).filter((chat) => chat.repository),
  conversation: (dashboard) => dashboard.tickets,
};

export const sidebarRows = (dashboard: Dashboard, view: ViewId | undefined, shown: string[]) => {
  const own = (view && OWN_LISTS[view]?.(dashboard)) ?? [];

  return new Set(
    [...conversationsOf(dashboard).filter((item) => shown.includes(item.key)), ...own]
      .filter((item) => !isArchived(item))
      .map((item) => item.key),
  );
};

export type LinkedOrchestratorRow = {
  key: string;
  instance: { url: string };
  runs?: readonly { instance?: { key?: string } }[];
};

type ListedLinked = Record<'waiting' | 'working' | 'snoozed', readonly LinkedOrchestratorRow[]>;

export const linkedRows = ({ waiting, working, snoozed }: ListedLinked) => [
  ...waiting,
  ...working,
  ...snoozed,
];

/**
 * The runs here that fold under an orchestrator's row from another instance, which names each one
 * by its key here, so they have no rows of their own while that row shows. One it doesn't name
 * yet, or a row from an instance that sends no runs, keeps its own.
 */
export const runsUnderLinked = (
  items: readonly Listed[],
  linked: readonly LinkedOrchestratorRow[],
) =>
  new Set(
    items.flatMap(({ key, runOf }) =>
      key &&
      linked.some(
        (row) =>
          row.key === runOf?.key &&
          row.instance.url === runOf.instance?.url &&
          row.runs?.some((run) => run.instance?.key === key),
      )
        ? [key]
        : [],
    ),
  );

export type ProjectSplit<T extends LinkedOrchestratorRow = LinkedOrchestratorRow> = {
  row: T;
  repository: string;
};

export const projectSplits = <T extends LinkedOrchestratorRow>(
  splits: readonly T[],
  chats: readonly Ticket[],
): ProjectSplit<T>[] =>
  splits.flatMap((row) => {
    const run = chats.find(
      (chat) =>
        chat.repository &&
        !isArchived(chat) &&
        chat.runOf?.key === row.key &&
        chat.runOf.instance?.url === row.instance.url &&
        row.runs?.some((item) => item.instance?.key === chat.key),
    );

    return run?.repository ? [{ row, repository: run.repository }] : [];
  });

export const chatsWithoutRuns = (dashboard: Dashboard | undefined) => {
  const chats = dashboard?.chats ?? [];

  const folded = runsUnder(
    chats,
    new Set(chats.filter((chat) => !isArchived(chat)).map((chat) => chat.key)),
  );

  return chats.filter((chat) => !folded.has(chat.key));
};

export const runsOf = (dashboard: Dashboard, key: string): Ticket[] =>
  conversationsOf(dashboard)
    .filter((item) => item.runOf?.key === key && !isArchived(item))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const withOrchestrators = (found: readonly Ticket[], all: readonly Ticket[]) => {
  const byKey = new Map(all.filter((item) => !isArchived(item)).map((item) => [item.key, item]));

  const rows = found.flatMap((item) => {
    const orchestrator = item.runOf && byKey.get(item.runOf.key);

    return orchestrator ? [orchestrator] : [item];
  });

  return rows.filter((item, index) => rows.indexOf(item) === index);
};

type FoldState = {
  chosen?: boolean;
  waiting: boolean;
  runs: readonly Pick<Ticket, 'key'>[];
  open: string;
};

export const runsUnfolded = ({ chosen, waiting, runs, open }: FoldState) =>
  chosen ?? (waiting || runs.some((run) => run.key === open));
