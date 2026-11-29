import { redirect } from '@tanstack/react-router';
import { ServerRangeSchema } from '@visor/shared/integrations/beszel';
import { param, searchSchema } from '@visor/ui/search-params';

import { rememberSearch, restoredSearch } from '~/web/router/remembered-search';

export const ServersSearchSchema = searchSchema({ range: param(ServerRangeSchema) });

export const rememberOverviewRange = rememberSearch('/servers', ServersSearchSchema);

type ServerEntered = Parameters<typeof rememberOverviewRange>[0] & { params: { id: string } };

/**
 * A server's page comes back at the range last picked on any server's, one choice for them all,
 * kept apart from the overview's, whose choices differ.
 */
export const rememberServerRange = ({ search, cause, params }: ServerEntered) => {
  const saved = restoredSearch('/servers/$id', ServersSearchSchema, { search, cause });

  if (saved)
    throw redirect({
      to: '/servers/$id',
      params,
      search: (previous) => ({ ...previous, ...saved }),
      replace: true,
    });
};
