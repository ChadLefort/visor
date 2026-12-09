import { DashboardSchema } from '@visor/shared/home/dashboard';
import { INSTANCES_EVENT } from '@visor/shared/link/instances';
import { dashboardEventsPath, VIEW_STREAMS } from '@visor/shared/streams/transport';

import { EXTENSION_PAIRINGS_KEY } from '~/web/browser/extension/settings/hooks';
import type { DesktopBrowser } from '~/web/browser/hooks';
import { useEventStream } from '~/web/data/event-stream';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { SETTINGS_KEY } from '~/web/settings/data';
import { TERMINAL_HARNESSES } from '~/web/terminal/harnesses';

export const useDashboardStream = (
  paused: boolean,
  { desktop, paneHost }: Pick<DesktopBrowser, 'desktop' | 'paneHost'>,
) => {
  const from = paneHost === undefined ? 'own' : { paneHost };

  return useEventStream(
    paused ? null : dashboardEventsPath(desktop ? from : undefined),
    VIEW_STREAMS.dashboard.event,
    DASHBOARD_KEY,
    DashboardSchema,
    undefined,
    // The instance list lives in Settings, which linking changes as instances join and leave.
    [
      { event: VIEW_STREAMS.dashboard.notice, key: EXTENSION_PAIRINGS_KEY },
      { event: INSTANCES_EVENT, key: SETTINGS_KEY },
    ],
    TERMINAL_HARNESSES,
  );
};
