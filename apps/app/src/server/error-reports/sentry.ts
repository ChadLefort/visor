import { release } from 'node:os';

import { getLogger } from '@logtape/logtape';
import type * as SentryBun from '@sentry/bun';
import {
  REPORT_DATA_COLLECTION,
  scrubReport,
} from '@visor/shared/error-reports/error-report-scrub';

import { createSerial } from '~/server/runtime/serialize';

import { neverInferringIp } from './transport';

type Sentry = typeof SentryBun;

// A warning, not an error: the log sink reports errors, and a failing reporter mustn't report itself.
const logger = getLogger(['visor', 'error-reports']);

export type Reporting = {
  dsn: string;
  release: string;
  environment: string;
  load: () => Promise<Sentry>;
};

export type Report = {
  category: string;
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
  const inTurn = createSerial();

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
    apply: (reporting: Reporting | undefined) =>
      inTurn(() =>
        settle(reporting).catch((error: unknown) => {
          running = false;
          logger.warning('Error reports could not change: {error}', { error });
        }),
      ),
    running: () => running,
    capture: ({ category, level, template, error }: Report) => {
      if (!running || !sentry) {
        return;
      }

      const { captureException, captureMessage, withScope } = sentry;

      withScope((scope) => {
        scope.setTag('logger', category);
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
