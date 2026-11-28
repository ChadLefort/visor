import type { Dashboard } from '@visor/shared/dashboard';

import { useNeeds } from '~/web/tickets/needs-you';

import { useToday } from './today';

/** What Home's cards read beside the dashboard, read once for all of them. */
export const useHomeSources = (dashboard: Dashboard | undefined) => ({
  needs: useNeeds(),
  today: useToday(dashboard),
});

export type HomeSources = ReturnType<typeof useHomeSources>;
