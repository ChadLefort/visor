import type { LogRecord, Sink } from '@logtape/logtape';

import type { ErrorReporter } from './reporter';

const templateOf = ({ rawMessage }: LogRecord) =>
  typeof rawMessage === 'string' ? rawMessage : rawMessage.join('{}');

/**
 * Sends errors the server logs to Sentry while reports are on. It reads the record's template and
 * the Error among its values, never the message with its values filled in, since a value can hold
 * anything.
 */
export const errorReportSink =
  (reporter: ErrorReporter): Sink =>
  (record) => {
    if (record.level !== 'error' && record.level !== 'fatal') return;

    reporter.capture({
      category: record.category.join('.'),
      level: record.level,
      template: templateOf(record),
      error: Object.values(record.properties).find((value) => value instanceof Error),
    });
  };
