import { useQuery } from '@tanstack/react-query';
import { AUTH_ENDPOINTS, SessionSchema } from '@visor/shared/auth/auth';
import { request } from '@visor/ui/api';

import { waitForLocalLaunch } from '~/web/auth/local-launch';
import { SESSION_KEY } from '~/web/data/query-keys';

export const useSession = () =>
  useQuery({
    queryKey: SESSION_KEY,
    queryFn: async ({ signal }) => {
      await waitForLocalLaunch();

      return request(AUTH_ENDPOINTS.session, SessionSchema, { signal });
    },
    retry: 1,
  });

export const useAuthenticated = () => {
  const session = useSession();

  return session.data?.authenticated === true && Boolean(session.data.owner?.id);
};
