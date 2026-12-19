import { createFileRoute } from '@tanstack/react-router';

import { rememberOverviewRange, UsageSearchSchema } from '~/web/usage/range-search';
import { UsageView } from '~/web/usage/UsageView';

export const Route = createFileRoute('/_workspace/usage/')({
  validateSearch: UsageSearchSchema,
  beforeLoad: rememberOverviewRange,
  component: UsageView,
});
