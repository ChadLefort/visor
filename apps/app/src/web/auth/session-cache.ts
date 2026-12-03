import type { QueryClient } from '@tanstack/react-query';
import type { Session } from '@visor/shared/auth/auth';

import { SESSION_KEY } from '~/web/data/query-keys';

export const replaceSession = async (client: QueryClient, session: Session) => {
  await client.cancelQueries();
  // Keep the observed session query so AuthGate sees the new identity immediately.
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
  client.getMutationCache().clear();
  client.setQueryData(SESSION_KEY, session);
};
