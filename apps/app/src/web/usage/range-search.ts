import { UsageRangeSchema } from '@visor/shared/models/usage-history';
import { param, searchSchema } from '@visor/ui/search-params';

import { rememberSearch } from '~/web/router/remembered-search';

// oxlint-disable-next-line visor/comments -- not `range`, which Servers' pages read with other values, as TanStack Router types every page's search together
export const UsageSearchSchema = searchSchema({ span: param(UsageRangeSchema) });

export const rememberOverviewRange = rememberSearch('/usage', UsageSearchSchema);

export const rememberProviderRange = rememberSearch('/usage/$provider', UsageSearchSchema);
