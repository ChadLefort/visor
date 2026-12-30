import { useQuery } from '@tanstack/react-query';
import { AUTH_ENDPOINTS, SessionSchema } from '@visor/shared/auth/auth';
import { request } from '@visor/ui/api';

import { waitForLocalLaunch } from '~/web/auth/local-launch';
import { SESSION_KEY } from '~/web/data/query-keys';

const readSession = (signal: AbortSignal) =>
  request(AUTH_ENDPOINTS.session, SessionSchema, { signal });

// oxlint-disable-next-line visor/comments -- Chrome gives a preloaded answer to the next read of its path, however old, so this uses up the ones from before sign-in
const dropPreloads = (signal: AbortSignal) => {
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="fetch"]');

  return Promise.allSettled(Array.from(links, ({ href }) => fetch(href, { signal })));
};

export const useSession = () =>
  useQuery({
    queryKey: SESSION_KEY,
    queryFn: async ({ signal }) => {
      await waitForLocalLaunch();

      const session = await readSession(signal);

      if (session.authenticated) return session;

      await dropPreloads(signal);

      return readSession(signal);
    },
    retry: 1,
  });

export const useAuthenticated = () => {
  const session = useSession();

  return session.data?.authenticated === true && Boolean(session.data.owner?.id);
};
