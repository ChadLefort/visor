import { queryOptions } from '@tanstack/react-query';
import { BESZEL_POLL_MS } from '@visor/shared/integrations/beszel';

import { serversOptions } from '~/web/servers/queries';

export const homeServersOptions = queryOptions({
  ...serversOptions('1h'),
  refetchInterval: (query) => (query.state.data?.connected === false ? false : BESZEL_POLL_MS),
});
