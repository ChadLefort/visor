import { queryOptions } from '@tanstack/react-query';
import { ErrorReportsStatusSchema } from '@visor/shared/error-reports';
import { request } from '@visor/ui/api';

/** What the server decided about error reports, which the setting alone doesn't say. */
export const errorReportsOptions = queryOptions({
  queryKey: ['error-reports'],
  meta: { settings: ['errorReports'] },
  queryFn: ({ signal }) => request('/api/error-reports', ErrorReportsStatusSchema, { signal }),
});
