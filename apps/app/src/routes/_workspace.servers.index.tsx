import { createFileRoute } from '@tanstack/react-router';

import { rememberOverviewRange, ServersSearchSchema } from '~/web/servers/range-search';
import { ServersView } from '~/web/servers/ServersView';

export const Route = createFileRoute('/_workspace/servers/')({
  validateSearch: ServersSearchSchema,
  beforeLoad: rememberOverviewRange,
  component: ServersView,
});
