import { release } from 'node:os';

import { getLogger } from '@logtape/logtape';
import { scrubReport } from '@visor/shared/error-report-scrub';

type Sentry = typeof import('@sentry/bun');

// A warning, not an error: the log sink reports errors, and a failing reporter mustn't report itself.
const logger = getLogger(['visor', 'error-reports']);

/**
 * Where this backend's reports go, while they're on, and how to load Sentry's code, which the
 * caller names so a process that never reports never has it in its bundle.
 */
export type Reporting = {
  dsn: string;
  release: string;
  environment: string;
  load: () => Promise<Sentry>;
};

export type Report = {
  category: string;
  level: 'error' | 'fatal';
  /** The log record's message before its values go in, so no value reaches Sentry as text. */
  template: string;
  error?: Error;
};

export const createErrorReporter = () => {
  let sentry: Sentry | undefined;
  let running = false;
  let queue: Promise<void> = Promise.resolve();

  const start = async ({ dsn, release: version, environment, load }: Reporting) => {
    sentry ??= await load();

    // Errors only: no tracing or profiling (no sample rates), no sessions, no breadcrumbs and no
    // request data. Only the integrations that catch errors are added, and a rejection nobody
    // handled still ends the process, as it does without Sentry.
    sentry.initWithoutDefaultIntegrations({
      dsn,
      release: version,
      environment,
      serverName: 'visor',
      sendClientReports: false,
      maxBreadcrumbs: 0,
      beforeBreadcrumb: () => null,
      beforeSend: scrubReport,
      enableRuntimeChannelInjection: false,
      initialScope: { contexts: { os: { name: process.platform, version: release() } } },
      integrations: [
        sentry.eventFiltersIntegration(),
        sentry.linkedErrorsIntegration(),
        sentry.dedupeIntegration(),
        sentry.onUncaughtExceptionIntegration(),
        sentry.onUnhandledRejectionIntegration({ mode: 'strict' }),
      ],
    });
    running = true;
  };

  const settle = async (reporting: Reporting | undefined) => {
    if (reporting) {
      if (!running) await start(reporting);

      return;
    }

    if (!running) return;

    running = false;
    await sentry?.close();
  };

  return {
    /** Makes Sentry run, or stop with none given; turned off, nothing more is sent. */
    apply: (reporting: Reporting | undefined) => {
      queue = queue
        .then(() => settle(reporting))
        .catch((error: unknown) => {
          running = false;
          logger.warning('Error reports could not change: {error}', { error });
        });

      return queue;
    },
    capture: ({ category, level, template, error }: Report) => {
      if (!running || !sentry) return;

      const { captureException, captureMessage, withScope } = sentry;

      withScope((scope) => {
        scope.setTag('logger', category);
        scope.setLevel(level);

        if (error) captureException(error);
        else captureMessage(template);
      });
    },
  };
};

export type ErrorReporter = ReturnType<typeof createErrorReporter>;

declare global {
  // Run from source, the daemon and the server bundle each load this module, so the process keeps one
  // reporter, or the log sink the daemon sets up would feed one that nothing ever turns on.
  var __visorErrorReporter: ErrorReporter | undefined;
}

/** The process's reporter, which the log sink reaches before any profile or setting is read. */
export const errorReporter = (globalThis.__visorErrorReporter ??= createErrorReporter());
