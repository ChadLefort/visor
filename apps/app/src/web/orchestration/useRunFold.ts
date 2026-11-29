import { isArchived } from '@visor/shared/archive';
import { conversationsOf } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { use } from 'react';
import { useStore } from 'zustand';

import { OpenRowContext } from '~/web/conversation-list/row';
import { useDashboardPart } from '~/web/data/dashboard';
import { layout, setRunsOpen } from '~/web/preferences/layout';

import { runsOf, runsUnfolded } from './fold';

const NO_RUNS: Ticket[] = [];
const NO_REMOTE: NonNullable<Ticket['runs']> = [];

type RunRow = NonNullable<Ticket['runs']>[number];

type FoldRow = { here: Ticket } | { remote: RunRow };

const useFold = (fold: string, runs: Ticket[], rows: readonly FoldRow[], waiting: boolean) => {
  const open = use(OpenRowContext);
  const chosen = useStore(layout, (state) => state.openRuns[fold]);
  const unfolded = runsUnfolded({ chosen, waiting, runs, open });

  return {
    runs,
    rows,
    count: rows.length,
    unfolded,
    open,
    toggle: () => setRunsOpen(fold, !unfolded),
  };
};

export const useRunFold = (orchestrator: Ticket) => {
  const archived = isArchived(orchestrator);
  const found = useDashboardPart((dashboard) => runsOf(dashboard, orchestrator.key)).data;
  const runs = archived ? NO_RUNS : (found ?? NO_RUNS);
  const remote = archived ? NO_REMOTE : (orchestrator.runs ?? NO_REMOTE);

  return useFold(
    orchestrator.key,
    runs,
    [...runs.map((here) => ({ here })), ...remote.map((run) => ({ remote: run }))],
    Boolean(orchestrator.runsWaiting?.length),
  );
};

type LinkedOrchestrator = { key: string; instance: { url: string }; runs?: readonly RunRow[] };

export const useLinkedRunFold = (fold: string, orchestrator: LinkedOrchestrator) => {
  const all = orchestrator.runs ?? NO_REMOTE;

  const here =
    useDashboardPart((dashboard) =>
      conversationsOf(dashboard).filter(
        ({ runOf, archivedAt }) =>
          !archivedAt &&
          runOf?.key === orchestrator.key &&
          runOf.instance?.url === orchestrator.instance.url,
      ),
    ).data ?? NO_RUNS;

  const runs = here.filter((item) => all.some((run) => run.instance?.key === item.key));

  // In the order the orchestrator's instance lists them, so every instance shows them alike.
  const rows = all.map((run): FoldRow => {
    const local = runs.find((item) => item.key === run.instance?.key);

    return local ? { here: local } : { remote: run };
  });

  return useFold(
    fold,
    runs,
    rows,
    all.some((run) => run.state === 'waiting'),
  );
};
