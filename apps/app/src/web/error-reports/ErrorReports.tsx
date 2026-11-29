import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import type { FC } from 'react';

import { useAuthenticated } from '~/web/auth/queries';

import { applyErrorReports } from './apply';
import { errorReportsOptions } from './data';

export const ErrorReports: FC = () => {
  const authenticated = useAuthenticated();
  const client = useQueryClient();
  const router = useRouter();
  const { data } = useQuery({ ...errorReportsOptions, enabled: authenticated });

  useEffect(() => {
    void applyErrorReports(data, client, router);
  }, [data, client, router]);

  useEffect(
    () => () => {
      void applyErrorReports(undefined, client, router);
    },
    [client, router],
  );

  return null;
};
