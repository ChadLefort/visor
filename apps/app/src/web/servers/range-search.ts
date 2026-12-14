import { ServerRangeSchema } from '@visor/shared/integrations/beszel';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { rememberSearch } from '~/web/router/remembered-search';

export const SERVERS_VIEWS = ['systems', 'containers'] as const;

const ServersViewSchema = z.enum(SERVERS_VIEWS);

export type ServersTab = z.infer<typeof ServersViewSchema>;

export const ServersSearchSchema = searchSchema({
  range: param(ServerRangeSchema),
  view: param(ServersViewSchema),
});

export const rememberOverviewRange = rememberSearch('/servers', ServersSearchSchema);

export const rememberServerRange = rememberSearch('/servers/$id', ServersSearchSchema);
