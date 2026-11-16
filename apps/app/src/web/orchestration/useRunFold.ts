import { isArchived } from '@visor/shared/archive';
import type { Ticket } from '@visor/shared/types';
import { use } from 'react';
import { useStore } from 'zustand';

import { OpenRowContext } from '@/web/conversation-list/row';
import { useDashboardPart } from '@/web/data/dashboard';
import { layout, setRunsOpen } from '@/web/preferences/layout';

import { runsOf, runsUnfolded } from './fold';

const NO_RUNS: Ticket[] = [];

/** An orchestrator's runs, and whether they show under its row. An archived one folds nothing. */
export const useRunFold = (orchestrator: Ticket) => {
  const archived = isArchived(orchestrator);
  const runs = useDashboardPart((dashboard) => runsOf(dashboard, orchestrator.key)).data;
  const open = use(OpenRowContext);
  const chosen = useStore(layout, (state) => state.openRuns[orchestrator.key]);
  const shown = archived ? NO_RUNS : (runs ?? NO_RUNS);
  const unfolded = runsUnfolded({ chosen, orchestrator, runs: shown, open });

  return {
    runs: shown,
    unfolded,
    open,
    toggle: () => setRunsOpen(orchestrator.key, !unfolded),
  };
};
