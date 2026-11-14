import { useQuery } from '@tanstack/react-query';
import { SessionSchema } from '@visor/shared/auth';
import { request } from '@visor/ui/api';

import { waitForLocalLaunch } from '@/web/auth/local-launch';
import { SESSION_KEY } from '@/web/data/query-keys';

export const useSession = () =>
  useQuery({
    queryKey: SESSION_KEY,
    queryFn: async ({ signal }) => {
      await waitForLocalLaunch();

      return request('/api/session', SessionSchema, { signal });
    },
    retry: 1,
  });

/** Signed in as the owner, which sending anything needs. */
export const useAuthenticated = () => {
  const session = useSession();

  return session.data?.authenticated === true && Boolean(session.data.owner?.id);
};
