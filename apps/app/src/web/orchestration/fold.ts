import { isArchived } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

type Listed = { key?: string; archivedAt?: string; runOf?: { key: string } };

/** The conversations that show a row of their own somewhere: every one not archived. */
export const listedKeys = (items: readonly Listed[]) =>
  new Set(items.flatMap((item) => (item.key && !isArchived(item) ? [item.key] : [])));

/**
 * Whether a run folds under its orchestrator's row rather than showing one of its own. A run whose
 * orchestrator isn't listed, archived or gone, keeps its own row, so it never goes missing.
 */
export const foldsUnder = (item: Listed, listed: ReadonlySet<string>) =>
  Boolean(item.runOf && listed.has(item.runOf.key));

/** The runs that fold under some row, which no list shows as rows of their own. */
export const foldedRuns = (items: readonly Listed[]) => {
  const listed = listedKeys(items);

  return new Set(items.flatMap((item) => (item.key && foldsUnder(item, listed) ? [item.key] : [])));
};

/** The dashboard's chats that show rows of their own, for a page that lists them all. */
export const chatsWithoutRuns = (dashboard: Dashboard | undefined) => {
  const folded = foldedRuns(conversationsOf(dashboard));

  return (dashboard?.chats ?? []).filter((chat) => !folded.has(chat.key));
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
  const listed = listedKeys(all);
  const byKey = new Map(all.map((item) => [item.key, item]));

  const rows = found.flatMap((item) => {
    const orchestrator = item.runOf && foldsUnder(item, listed) && byKey.get(item.runOf.key);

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
