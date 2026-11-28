import {
  type Config,
  configure,
  getAnsiColorFormatter,
  getConfig,
  getLogger,
  getTextFormatter,
  isLogLevel,
} from '@logtape/logtape';

import { memoPromise } from '~/server/cache/promises';
import { errorReportSink } from '~/server/error-reports/log-sink';
import { errorReporter } from '~/server/error-reports/reporter';

import { redactedConsoleSink } from './redaction';

type LoggingOptions = {
  env?: NodeJS.ProcessEnv;
  terminal?: boolean;
  output?: Console;
};

// Tests show only errors unless VISOR_LOG_LEVEL asks for more.
const lowestLevel = (env: NodeJS.ProcessEnv) => {
  const level = env.VISOR_LOG_LEVEL?.trim().toLowerCase();

  if (level && isLogLevel(level)) return level;

  return env.NODE_ENV === 'test' ? 'error' : 'info';
};

/**
 * Every `['visor', ...]` category prints to the console: colored in a terminal, plain timestamped
 * lines when the daemon's output goes to backend.log or systemd's journal.
 */
export const loggingConfig = ({
  env = process.env,
  terminal = Boolean(process.stdout.isTTY),
  output,
}: LoggingOptions = {}): Config<'console' | 'reports', never> => {
  const formatter = terminal
    ? getAnsiColorFormatter({ timestamp: 'time', value: 'bare' })
    : getTextFormatter({ timestamp: 'date-time-timezone', value: 'bare' });

  return {
    sinks: {
      console: redactedConsoleSink(formatter, output),
      reports: errorReportSink(errorReporter),
    },
    loggers: [
      { category: ['visor'], sinks: ['console', 'reports'], lowestLevel: lowestLevel(env) },
      { category: ['logtape', 'meta'], sinks: ['console'], lowestLevel: 'warning' },
    ],
  };
};

/** Sets up the server's loggers once per process; later calls keep the first setup. */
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
