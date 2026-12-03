import { StartupLoading } from '@visor/ui/feedback/ui';

import { DashboardSearchSchema } from './search';

/**
 * The workspace's and Settings' route options: rendered in the browser alone, with the layout in
 * the search. Without server rendering, the server sends the loading screen and the app takes over
 * from it. It's already up, so the router's default half-second minimum would only hold it back.
 */
export const clientPage = {
  validateSearch: DashboardSearchSchema,
  ssr: false,
  pendingComponent: () => <StartupLoading label="Connecting to Visor" />,
  pendingMinMs: 0,
} as const;
