import { useQuery } from '@tanstack/react-query';
import { AUTH_ENDPOINTS, SessionSchema } from '@visor/shared/auth/auth';
import { request } from '@visor/ui/api';

import { waitForLocalLaunch } from '~/web/auth/local-launch';
import { STARTUP_READS } from '~/web/auth/startup-reads';
import { SESSION_KEY } from '~/web/data/query-keys';

const readSession = (signal: AbortSignal) =>
  request(AUTH_ENDPOINTS.session, SessionSchema, { signal });

// oxlint-disable-next-line visor/comments -- Chrome hands a preloaded answer to the next read of its path, however old it is
/** Uses up what the page asked for before anyone signed in, so signing in gets new answers. */
const dropStartupReads = (signal: AbortSignal) =>
  Promise.allSettled(STARTUP_READS.map((path) => fetch(path, { signal })));

export const useSession = () =>
  useQuery({
    queryKey: SESSION_KEY,
    queryFn: async ({ signal }) => {
      await waitForLocalLaunch();

      const session = await readSession(signal);

      if (session.authenticated) return session;

      await dropStartupReads(signal);

      return readSession(signal);
    },
    retry: 1,
  });

export const useAuthenticated = () => {
  const session = useSession();

  return session.data?.authenticated === true && Boolean(session.data.owner?.id);
};
