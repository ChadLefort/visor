import type { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import type { ErrorReportsStatus } from '@visor/shared/error-reports/error-reports';

import type * as ReporterModule from './reporter';

let reporter: Promise<typeof ReporterModule> | undefined;
let stopListening: (() => void) | undefined;
let generation = 0;
let queue: Promise<void> = Promise.resolve();

const listen = (client: QueryClient, router: AnyRouter, report: (error: unknown) => void) => {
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

const apply = async (
  current: number,
  status: ErrorReportsStatus | undefined,
  client: QueryClient,
  router: AnyRouter,
) => {
  if (current !== generation) {
    return;
  }

  try {
    stopListening?.();
    stopListening = undefined;

    const on = status?.state === 'on';

    if (on) {
      reporter ??= import('./reporter');
    }

    const loaded = await reporter;

    if (!loaded || current !== generation) {
      return;
    }

    await loaded.applyStatus(status);

    if (on && current === generation) {
      stopListening = listen(client, router, loaded.report);
    }
  } catch (error) {
    reporter = undefined;
    console.warn('Error reports could not change.', error);
  }
};

export const applyErrorReports = (
  status: ErrorReportsStatus | undefined,
  client: QueryClient,
  router: AnyRouter,
) => {
  const current = ++generation;

  queue = queue.then(() => apply(current, status, client, router));

  return queue;
};
