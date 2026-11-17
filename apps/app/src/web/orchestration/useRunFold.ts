import { isArchived } from '@visor/shared/archive';
import { conversationsOf } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { use } from 'react';
import { useStore } from 'zustand';

import { OpenRowContext } from '@/web/conversation-list/row';
import { useDashboardPart } from '@/web/data/dashboard';
import { layout, setRunsOpen } from '@/web/preferences/layout';

import { runsOf, runsUnfolded } from './fold';

const NO_RUNS: Ticket[] = [];
const NO_REMOTE: NonNullable<Ticket['runs']> = [];

/**
 * An orchestrator's runs here, then those on other instances, and whether they show under its
 * row. An archived one folds nothing.
 */
export const useRunFold = (orchestrator: Ticket) => {
  const archived = isArchived(orchestrator);
  const runs = useDashboardPart((dashboard) => runsOf(dashboard, orchestrator.key)).data;
  const open = use(OpenRowContext);
  const chosen = useStore(layout, (state) => state.openRuns[orchestrator.key]);
  const shown = archived ? NO_RUNS : (runs ?? NO_RUNS);
  const remote = archived ? NO_REMOTE : (orchestrator.runs ?? NO_REMOTE);
  const unfolded = runsUnfolded({ chosen, orchestrator, runs: shown, open });

  return {
    runs: shown,
    remote,
    count: shown.length + remote.length,
    unfolded,
    open,
    toggle: () => setRunsOpen(orchestrator.key, !unfolded),
  };
};

type RunRow = NonNullable<Ticket['runs']>[number];

type LinkedOrchestrator = { key: string; instance: { url: string }; runs?: readonly RunRow[] };

/**
 * The runs of an orchestrator on another instance, as its row there says: those that live here as
 * their conversations here, the rest on their instances. `fold` keys the owner's choice to show them.
 */
export const useLinkedRunFold = (fold: string, orchestrator: LinkedOrchestrator) => {
  const all = orchestrator.runs ?? NO_REMOTE;
  const conversations = useDashboardPart(conversationsOf).data ?? NO_RUNS;
  const open = use(OpenRowContext);
  const chosen = useStore(layout, (state) => state.openRuns[fold]);

  const localOf = (run: RunRow) =>
    conversations.find(
      (item) =>
        item.key === run.instance?.key &&
        item.runOf?.key === orchestrator.key &&
        item.runOf.instance?.url === orchestrator.instance.url &&
        !isArchived(item),
    );

  const runs = all.flatMap((run) => localOf(run) ?? []);
  const remote = all.filter((run) => !localOf(run));

  const unfolded =
    chosen ?? (all.some((run) => run.state === 'waiting') || runs.some((run) => run.key === open));

  return {
    runs,
    remote,
    count: all.length,
    unfolded,
    open,
    toggle: () => setRunsOpen(fold, !unfolded),
  };
};
