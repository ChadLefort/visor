import type { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import type { ErrorReportsStatus } from '@visor/shared/error-reports';

let reporter: Promise<typeof import('./reporter')> | undefined;
let stopListening: (() => void) | undefined;

const listen = (client: QueryClient, router: AnyRouter, report: (error: unknown) => void) => {
  // A failed query or mutation, and an error a route's page threw.
  const stopQueries = client.getQueryCache().subscribe(({ type, ...event }) => {
    if (type === 'updated' && 'action' in event && event.action.type === 'error')
      report(event.action.error);
  });

  const stopMutations = client.getMutationCache().subscribe(({ type, ...event }) => {
    if (type === 'updated' && 'action' in event && event.action.type === 'error')
      report(event.action.error);
  });

  router.update({ ...router.options, defaultOnCatch: report });

  return () => {
    stopQueries();
    stopMutations();
    router.update({ ...router.options, defaultOnCatch: undefined });
  };
};

/**
 * Starts Sentry in this page when the server says reports are on, and stops it when it doesn't.
 * The SDK's chunk loads only on the first, so a page with reports off never fetches it.
 */
export const applyErrorReports = async (
  status: ErrorReportsStatus | undefined,
  client: QueryClient,
  router: AnyRouter,
) => {
  try {
    stopListening?.();
    stopListening = undefined;

    if (status?.state === 'on') {
      reporter ??= import('./reporter');

      const loaded = await reporter;

      await loaded.applyStatus(status);
      stopListening = listen(client, router, loaded.report);

      return;
    }

    await (await reporter)?.applyStatus(status);
  } catch (error) {
    reporter = undefined;
    console.warn('Error reports could not load.', error);
  }
};
