import { isCancelledError } from '@tanstack/react-query';
import { REPORT_DATA_COLLECTION, scrubReport } from '@visor/shared/error-report-scrub';
import type { ErrorReportsStatus } from '@visor/shared/error-reports';
import { ApiError } from '@visor/ui/api';

import { isChunkLoadError } from '@/web/router/new-build';

let running = false;

// Failures the app expects: a refused request, a page that left, a backend restarting, or a file
// of an older build.
const reportable = (error: unknown) =>
  !(
    isChunkLoadError(error) ||
    isCancelledError(error) ||
    (error instanceof ApiError && error.status < 500) ||
    (error instanceof TypeError && /fetch|network|load failed/i.test(error.message))
  );

// Named imports, so the bundle keeps only what's used and not the SDK's replay, feedback and tracing.
const loadSentry = async () => {
  const {
    init,
    close,
    captureException,
    globalHandlersIntegration,
    eventFiltersIntegration,
    linkedErrorsIntegration,
    dedupeIntegration,
  } = await import('@sentry/browser');

  return {
    init,
    close,
    captureException,
    globalHandlersIntegration,
    eventFiltersIntegration,
    linkedErrorsIntegration,
    dedupeIntegration,
  };
};

let sentry: Awaited<ReturnType<typeof loadSentry>> | undefined;
let queue: Promise<void> = Promise.resolve();

const start = async (status: Extract<ErrorReportsStatus, { state: 'on' }>) => {
  const { web } = status.dsn;

  if (!web) return;

  sentry ??= await loadSentry();

  // Errors only: no tracing, replay, feedback widget or sessions, and no breadcrumbs. Only the
  // integrations that catch errors are added, so nothing records what the page does.
  sentry.init({
    dsn: web,
    release: status.release,
    environment: status.environment,
    defaultIntegrations: false,
    dataCollection: REPORT_DATA_COLLECTION,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    beforeSend: (event, hint) => (reportable(hint.originalException) ? scrubReport(event) : null),
    integrations: [
      sentry.globalHandlersIntegration(),
      sentry.eventFiltersIntegration(),
      sentry.linkedErrorsIntegration(),
      sentry.dedupeIntegration(),
    ],
  });
  running = true;
};

const settle = async (status: ErrorReportsStatus | undefined) => {
  if (status?.state === 'on') {
    if (!running) await start(status);

    return;
  }

  if (!running) return;

  running = false;
  await sentry?.close();
};

export const applyStatus = (status: ErrorReportsStatus | undefined) => {
  queue = queue
    .then(() => settle(status))
    .catch((error: unknown) => {
      running = false;
      console.warn('Error reports could not change.', error);
    });

  return queue;
};

export const report = (error: unknown) => {
  if (running) sentry?.captureException(error);
};
