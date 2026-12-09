import { queryOptions } from '@tanstack/react-query';
import { ErrorReportsStatusSchema } from '@visor/shared/error-reports/error-reports';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ErrorReportsApp } from '~/server/error-reports/route';

const api = hc<ErrorReportsApp>('/api');

const ERROR_REPORTS_KEY = ['error-reports'] as const;

export const errorReportsOptions = queryOptions({
  queryKey: ERROR_REPORTS_KEY,
  meta: { settings: ['errorReports'] },
  queryFn: async ({ signal }) =>
    ErrorReportsStatusSchema.parse(
      await call(api['error-reports'].$get(undefined, { init: { signal } })),
    ),
});
