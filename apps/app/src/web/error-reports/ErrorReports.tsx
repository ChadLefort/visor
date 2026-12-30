import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import type { FC } from 'react';

import { useAuthenticated } from '~/web/auth/queries';

import { errorReportsOptions } from './data';
import { startReports } from './reporter';

export const ErrorReports: FC = () => {
  const authenticated = useAuthenticated();
  const client = useQueryClient();
  const router = useRouter();
  const { data } = useQuery({ ...errorReportsOptions, enabled: authenticated });

  useEffect(() => startReports(data, client, router), [data, client, router]);

  return null;
};
