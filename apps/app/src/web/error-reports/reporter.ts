import {
  captureException,
  close,
  dedupeIntegration,
  eventFiltersIntegration,
  globalHandlersIntegration,
  init,
  linkedErrorsIntegration,
} from '@sentry/browser';
import { CancelledError } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import {
  REPORT_DATA_COLLECTION,
  scrubReport,
} from '@visor/shared/error-reports/error-report-scrub';
import type { ErrorReportsStatus } from '@visor/shared/error-reports/error-reports';
import { ApiError } from '@visor/ui/api';

import { isChunkLoadError } from '~/web/router/new-build';

const reportable = (error: unknown) =>
  !(
    isChunkLoadError(error) ||
    error instanceof CancelledError ||
    error instanceof ApiError ||
    (error instanceof TypeError && /fetch|network|load failed/i.test(error.message))
  );

// oxlint-disable-next-line visor/comments -- how TanStack Router calls defaultOnCatch
// The router passes React's error info too, which Sentry would read as a hint.
const report = (error: unknown) => void captureException(error);

const listen = (client: QueryClient, router: AnyRouter) => {
  const onEvent = (event: { type: string; action?: { type: string; error?: unknown } }) => {
    if (event.type === 'updated' && event.action?.type === 'error') {
      report(event.action.error);
    }
  };

  const stopQueries = client.getQueryCache().subscribe(onEvent);
  const stopMutations = client.getMutationCache().subscribe(onEvent);

  const previousOnCatch = router.options.defaultOnCatch;

  router.update({ ...router.options, defaultOnCatch: report });

  return () => {
    stopQueries();
    stopMutations();
    router.update({ ...router.options, defaultOnCatch: previousOnCatch });
  };
};

export const startReports = (
  status: ErrorReportsStatus | undefined,
  client: QueryClient,
  router: AnyRouter,
) => {
  if (status?.state !== 'on' || !status.dsn.web) return;

  // Errors only: no tracing, replay, feedback widget or sessions, and no breadcrumbs. Only the
  // integrations that catch errors are added, so nothing records what the page does.
  init({
    dsn: status.dsn.web,
    release: status.release,
    environment: status.environment,
    defaultIntegrations: false,
    dataCollection: REPORT_DATA_COLLECTION,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    beforeSend: (event, hint) => (reportable(hint.originalException) ? scrubReport(event) : null),
    integrations: [
      globalHandlersIntegration(),
      eventFiltersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
    ],
  });

  const stopListening = listen(client, router);

  return () => {
    stopListening();
    void close();
  };
};
