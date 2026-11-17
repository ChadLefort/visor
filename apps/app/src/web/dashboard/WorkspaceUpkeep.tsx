import type { Dashboard } from '@visor/shared/dashboard';
import { NEEDS_YOU_SHOWN } from '@visor/shared/needs-you';

import { useAutoArchive } from '@/web/archive/auto-archive';
import { useRememberNeeds } from '@/web/shell/sidebar-shape';
import { usePruneDismissals } from '@/web/tickets/need-dismissals';
import { useNeeds } from '@/web/tickets/needs-you';

/**
 * What the workspace keeps up behind the page, once however many sidebars show: archiving what's
 * done, pruning dismissals that hide nothing now, and remembering Needs you's shape for the next
 * load's skeleton.
 */
export const WorkspaceUpkeep = ({ dashboard }: { dashboard?: Dashboard }) => {
  const needs = useNeeds();
  const settled = Boolean(dashboard) && !needs.loading;

  useAutoArchive();
  usePruneDismissals(needs.stale);
  useRememberNeeds(
    settled
      ? {
          rows: Math.min(needs.all.length, NEEDS_YOU_SHOWN),
          more: needs.all.length > NEEDS_YOU_SHOWN,
          dismissed: needs.dismissed.length > 0,
        }
      : undefined,
  );

  return null;
};
