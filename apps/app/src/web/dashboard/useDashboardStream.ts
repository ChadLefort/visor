import { DashboardSchema } from '@visor/shared/home/dashboard';
import { DASHBOARD_NOTICES } from '@visor/shared/streams/stream-notices';
import { dashboardEventsPath, VIEW_STREAMS } from '@visor/shared/streams/transport';

import { useEventStream } from '~/web/data/event-stream';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { TERMINAL_HARNESSES } from '~/web/terminal/harnesses';

export const useDashboardStream = (paused: boolean, desktop: boolean) =>
  useEventStream(
    paused ? null : dashboardEventsPath(desktop),
    VIEW_STREAMS.dashboard.event,
    DASHBOARD_KEY,
    DashboardSchema,
    undefined,
    DASHBOARD_NOTICES,
    TERMINAL_HARNESSES,
  );
