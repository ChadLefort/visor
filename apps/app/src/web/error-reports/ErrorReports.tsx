import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type FC, useEffect } from 'react';

import { useAuthenticated } from '@/web/auth/queries';

import { applyErrorReports } from './apply';
import { errorReportsOptions } from './data';

/** Runs Sentry in this page while the server says error reports are on. Draws nothing. */
export const ErrorReports: FC = () => {
  const authenticated = useAuthenticated();
  const client = useQueryClient();
  const router = useRouter();
  const { data } = useQuery({ ...errorReportsOptions, enabled: authenticated });

  useEffect(() => {
    void applyErrorReports(data, client, router);
  }, [data, client, router]);

  // Turning reports off unmounts this, which stops Sentry and the listeners on the spot.
  useEffect(
    () => () => {
      void applyErrorReports(undefined, client, router);
    },
    [client, router],
  );

  return null;
};
