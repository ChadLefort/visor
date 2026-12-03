import { queryOptions } from '@tanstack/react-query';
import { ErrorReportsStatusSchema } from '@visor/shared/error-reports/error-reports';
import { request } from '@visor/ui/api';

export const errorReportsOptions = queryOptions({
  queryKey: ['error-reports'],
  meta: { settings: ['errorReports'] },
  queryFn: ({ signal }) => request('/api/error-reports', ErrorReportsStatusSchema, { signal }),
});
