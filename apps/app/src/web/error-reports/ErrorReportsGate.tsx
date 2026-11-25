import { ClientOnly } from '@tanstack/react-router';
import { type FC, lazy, Suspense } from 'react';

import { useSettings } from '@/web/settings/useSettings';

// Its chunk loads, and the server is asked what to do, only once the owner has turned reports on,
// so a page with them off carries and requests nothing.
const ErrorReports = lazy(() =>
  import('./ErrorReports').then((module) => ({ default: module.ErrorReports })),
);

export const ErrorReportsGate: FC = () =>
  useSettings(false).data?.settings.errorReports === true ? (
    <ClientOnly>
      <Suspense>
        <ErrorReports />
      </Suspense>
    </ClientOnly>
  ) : null;
