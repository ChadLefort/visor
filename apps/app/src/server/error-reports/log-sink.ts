import type { LogRecord, Sink } from '@logtape/logtape';

import type { ErrorReporter } from './reporter';

const templateOf = ({ rawMessage }: LogRecord) =>
  typeof rawMessage === 'string' ? rawMessage : rawMessage.join('{}');

// The only values of a record that become tags: which model and provider the work ran on.
const TAGS = ['model', 'provider'] as const;

/**
 * Sends errors the server logs to Sentry while reports are on. It reads the record's template, the
 * Error among its values and its model and provider, never the message with its values filled in,
 * since a value can hold anything.
 */
export const errorReportSink =
  (reporter: Pick<ErrorReporter, 'capture'>): Sink =>
  (record) => {
    if (record.level !== 'error' && record.level !== 'fatal') return;

    const tags = Object.fromEntries(
      TAGS.flatMap((name) => {
        const value = record.properties[name];

        return typeof value === 'string' ? [[name, value.slice(0, 100)]] : [];
      }),
    );

    reporter.capture({
      category: record.category.join('.'),
      level: record.level,
      template: templateOf(record),
      error: Object.values(record.properties).find((value) => value instanceof Error),
      ...(Object.keys(tags).length ? { tags } : {}),
    });
  };
