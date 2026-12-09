import {
  configure,
  getAnsiColorFormatter,
  getConfig,
  getLogger,
  getTextFormatter,
  isLogLevel,
} from '@logtape/logtape';
import type { Config } from '@logtape/logtape';

import { memoPromise } from '~/server/cache/promises';
import { errorReportSink } from '~/server/error-reports/log-sink';
import { errorReporter } from '~/server/error-reports/reporter';

import { redactedConsoleSink } from './redaction';

const lowestLevel = () => {
  const level = process.env.VISOR_LOG_LEVEL?.trim().toLowerCase();

  return level && isLogLevel(level) ? level : 'info';
};

export const loggingConfig = (output?: Console): Config<'console' | 'reports', never> => {
  const formatter =
    !output && process.stdout.isTTY
      ? getAnsiColorFormatter({ timestamp: 'time', value: 'bare' })
      : getTextFormatter({ timestamp: 'date-time-timezone', value: 'bare' });

  return {
    sinks: {
      console: redactedConsoleSink(formatter, output),
      reports: errorReportSink(errorReporter),
    },
    loggers: [
      { category: ['visor'], sinks: ['console', 'reports'], lowestLevel: lowestLevel() },
      { category: ['logtape', 'meta'], sinks: ['console'], lowestLevel: 'warning' },
    ],
  };
};

export const configureLogging = memoPromise(
  () => (getConfig() ? Promise.resolve() : configure(loggingConfig())),
  { cacheErrors: true },
);

/** A command's failure: the cause goes to the redacted log, the person reads `message`. */
export const reportCommandFailure = async (command: string, message: string, error: unknown) => {
  await configureLogging();
  getLogger(['visor', 'command', command]).error('{error}', { error });
  console.error(message);
  process.exitCode = 1;
};
