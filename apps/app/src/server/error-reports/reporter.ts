import { release } from 'node:os';

import { getLogger } from '@logtape/logtape';
import type * as SentryBun from '@sentry/bun';
import {
  REPORT_DATA_COLLECTION,
  scrubReport,
} from '@visor/shared/error-reports/error-report-scrub';

import { sampleTrace, scrubSpan } from './tracing';
import { neverInferringIp } from './transport';

type Sentry = typeof SentryBun;

type Span = ReturnType<Sentry['startInactiveSpan']>;

// A warning, not an error: the log sink reports errors, and a failing reporter mustn't report itself.
const logger = getLogger(['visor', 'error-reports']);

export type Reporting = {
  dsn: string;
  release: string;
  environment: string;
  load: () => Promise<Sentry>;
};

export type SpanOptions = {
  name: string;
  op: string;
  attributes: Record<string, string>;
  under?: SpanHandle;
};

export type SpanHandle = {
  end: (failed?: boolean) => void;
  set: (attributes: Record<string, string>) => void;
  readonly span: Span;
};

export type Report = {
  category: string;
  tags?: Record<string, string>;
  level: 'error' | 'fatal';
  // Message template before interpolation so interpolated values never reach Sentry.
  template: string;
  error?: Error;
};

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
      if (!running) {
        await start(reporting);
      }

      return;
    }

    if (!running) {
      return;
    }

    running = false;
    await sentry?.close();
  };

  return {
    apply: (reporting: Reporting | undefined) => {
      queue = queue
        .then(() => settle(reporting))
        .catch((error: unknown) => {
          running = false;
          logger.warning('Error reports could not change: {error}', { error });
        });

      return queue;
    },
    running: () => running,
    startSpan: ({ name, op, attributes, under }: SpanOptions): SpanHandle | undefined => {
      if (!running || !sentry) {
        return undefined;
      }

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
          if (failed) {
            span.setStatus({ code: 2, message: 'internal_error' });
          }

          span.end();
        },
      };
    },
    capture: ({ category, tags, level, template, error }: Report) => {
      if (!running || !sentry) {
        return;
      }

      const { captureException, captureMessage, withScope } = sentry;

      withScope((scope) => {
        scope.setTag('logger', category);

        for (const [name, value] of Object.entries(tags ?? {})) {
          scope.setTag(name, value);
        }

        scope.setLevel(level);

        if (error) {
          captureException(error);
        } else {
          captureMessage(template);
        }
      });
    },
  };
};

export type ErrorReporter = ReturnType<typeof createErrorReporter>;

declare global {
  // Run from source, the daemon and the server bundle each load this module, so share one reporter.
  var __visorErrorReporter: ErrorReporter | undefined;
}

export const errorReporter = (globalThis.__visorErrorReporter ??= createErrorReporter());
