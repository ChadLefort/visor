import type { Dashboard } from '@visor/shared/home/dashboard';

import { useNeeds } from '~/web/tickets/needs-you';

import { useToday } from './today';

export const useHomeSources = (dashboard: Dashboard | undefined) => ({
  needs: useNeeds(),
  today: useToday(dashboard),
});

export type HomeSources = ReturnType<typeof useHomeSources>;
