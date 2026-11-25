import { release } from 'node:os';

import { getLogger } from '@logtape/logtape';
import { REPORT_DATA_COLLECTION, scrubReport } from '@visor/shared/error-report-scrub';

import { sampleTrace, scrubSpan } from './tracing';
import { neverInferringIp } from './transport';

type Sentry = typeof import('@sentry/bun');

type Span = ReturnType<Sentry['startInactiveSpan']>;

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

/** What a span of Pi Durable work starts with. */
export type SpanOptions = {
  name: string;
  op: string;
  attributes: Record<string, string>;
  /** The span this one runs under; without one it starts a trace of its own. */
  under?: SpanHandle;
};

export type SpanHandle = {
  end: (failed?: boolean) => void;
  /** Adds attributes to the span while it runs. */
  set: (attributes: Record<string, string>) => void;
  readonly span: Span;
};

export type Report = {
  category: string;
  /** Which model and provider the failed work was running on, when Visor knows. */
  tags?: Record<string, string>;
  level: 'error' | 'fatal';
  /** The log record's message before its values go in, so no value reaches Sentry as text. */
  template: string;
  error?: Error;
};

/**
 * Errors, and the runs and tool calls of Pi Durable: no profiling, sessions, breadcrumbs or request
 * data, and the sampler turns every other trace down. Only the integrations that catch errors are
 * added, and a rejection nobody handled still ends the process, as it does without Sentry.
 */
const initOptions = (
  loaded: Sentry,
  { dsn, release: version, environment }: Pick<Reporting, 'dsn' | 'release' | 'environment'>,
): Parameters<Sentry['initWithoutDefaultIntegrations']>[0] => ({
  dsn,
  release: version,
  environment,
  serverName: 'visor',
  sendClientReports: false,
  maxBreadcrumbs: 0,
  beforeBreadcrumb: () => null,
  dataCollection: REPORT_DATA_COLLECTION,
  transport: (options) => neverInferringIp(loaded.makeFetchTransport(options)),
  beforeSend: scrubReport,
  tracesSampler: sampleTrace,
  beforeSendSpan: scrubSpan,
  enableRuntimeChannelInjection: false,
  initialScope: { contexts: { os: { name: process.platform, version: release() } } },
  integrations: [
    loaded.eventFiltersIntegration(),
    loaded.linkedErrorsIntegration(),
    loaded.dedupeIntegration(),
    loaded.onUncaughtExceptionIntegration(),
    loaded.onUnhandledRejectionIntegration({ mode: 'strict' }),
  ],
});

export const createErrorReporter = () => {
  let sentry: Sentry | undefined;
  let running = false;
  let queue: Promise<void> = Promise.resolve();

  const start = async ({ dsn, release: version, environment, load }: Reporting) => {
    const loaded = (sentry ??= await load());

    loaded.initWithoutDefaultIntegrations(
      initOptions(loaded, { dsn, release: version, environment }),
    );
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
    /** Whether reports are on. */
    running: () => running,
    /** A span that ends when the work does, or nothing while reports are off. */
    startSpan: ({ name, op, attributes, under }: SpanOptions): SpanHandle | undefined => {
      if (!running || !sentry) return undefined;

      const span = sentry.startInactiveSpan({
        name,
        op,
        attributes,
        parentSpan: under?.span ?? null,
        forceTransaction: !under,
      });

      return {
        span,
        set: (more) => span.setAttributes(more),
        end: (failed) => {
          if (failed) span.setStatus({ code: 2, message: 'internal_error' });

          span.end();
        },
      };
    },
    capture: ({ category, tags, level, template, error }: Report) => {
      if (!running || !sentry) return;

      const { captureException, captureMessage, withScope } = sentry;

      withScope((scope) => {
        scope.setTag('logger', category);

        for (const [name, value] of Object.entries(tags ?? {})) scope.setTag(name, value);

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
