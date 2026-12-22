import { isArchived } from '../chats/archive';
import type { Ticket } from '../chats/ticket';
import { conversationsOf } from '../home/dashboard';
import type { Dashboard } from '../home/dashboard';

export type ListedItem = {
  key?: string;
  archivedAt?: string;
  runOf?: { key: string; instance?: { url: string } };
};

/**
 * The runs that fold under an orchestrator's row where `shown` has one, and so have no row of
 * their own there. A run whose orchestrator has no row in that list, or is archived, keeps its own.
 */
export const runsUnder = (items: readonly ListedItem[], shown: ReadonlySet<string>) =>
  new Set(
    items.flatMap((item) =>
      item.key && item.runOf && !isArchived(item) && shown.has(item.runOf.key) ? [item.key] : [],
    ),
  );

export const foldedRuns = (dashboard: Dashboard) => {
  const items = conversationsOf(dashboard);

  return runsUnder(items, new Set(items.filter((item) => !isArchived(item)).map(({ key }) => key)));
};

export const runsOf = (dashboard: Dashboard, key: string): Ticket[] =>
  conversationsOf(dashboard)
    .filter((item) => item.runOf?.key === key && !isArchived(item))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

type FoldState = {
  chosen?: boolean;
  waiting: boolean;
  runs: readonly Pick<Ticket, 'key'>[];
  open: string;
};

export const runsUnfolded = ({ chosen, waiting, runs, open }: FoldState) =>
  chosen ?? (waiting || runs.some((run) => run.key === open));
