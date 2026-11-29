import { ClientOnly } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import type { FC } from 'react';

import { useSettings } from '~/web/settings/useSettings';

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
