import { isArchived } from '@visor/shared/chats/archive';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { ViewId } from '@visor/shared/navigation/views';
import { sectionView } from '@visor/shared/navigation/web-shell';
import type { ListedItem } from '@visor/shared/workflow/run-rows';

export const sidebarRows = (dashboard: Dashboard, view: ViewId | undefined, shown: string[]) => {
  const own = new Set(
    (dashboard.sections ?? []).flatMap(({ id, keys }) => (sectionView(id) === view ? keys : [])),
  );

  return new Set(
    conversationsOf(dashboard)
      .filter((item) => (shown.includes(item.key) || own.has(item.key)) && !isArchived(item))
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
  items: readonly ListedItem[],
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

export const withOrchestrators = (found: readonly Ticket[], all: readonly Ticket[]) => {
  const byKey = new Map(all.filter((item) => !isArchived(item)).map((item) => [item.key, item]));

  const rows = found.flatMap((item) => {
    const orchestrator = item.runOf && byKey.get(item.runOf.key);

    return orchestrator ? [orchestrator] : [item];
  });

  return rows.filter((item, index) => rows.indexOf(item) === index);
};
