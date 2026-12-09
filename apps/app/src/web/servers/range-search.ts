import { ServerRangeSchema } from '@visor/shared/integrations/beszel';
import { param, searchSchema } from '@visor/ui/search-params';

import { rememberSearch } from '~/web/router/remembered-search';

export const ServersSearchSchema = searchSchema({ range: param(ServerRangeSchema) });

export const rememberOverviewRange = rememberSearch('/servers', ServersSearchSchema);

export const rememberServerRange = rememberSearch('/servers/$id', ServersSearchSchema);
