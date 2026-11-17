import { isArchived } from '@visor/shared/archive';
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
