import type { LogRecord, Sink } from '@logtape/logtape';

import type { ErrorReporter } from './sentry';

const templateOf = ({ rawMessage }: LogRecord) =>
  typeof rawMessage === 'string' ? rawMessage : rawMessage.join('{}');

// oxlint-disable-next-line visor/comments -- LogTape's message has the values filled in; rawMessage doesn't
// The template is sent, never the message, so logged values don't leak.
export const errorReportSink =
  (reporter: Pick<ErrorReporter, 'capture'>): Sink =>
  (record) => {
    if (record.level !== 'error' && record.level !== 'fatal') return;

    reporter.capture({
      category: record.category.join('.'),
      level: record.level,
      template: templateOf(record),
      error: Object.values(record.properties).find((value) => value instanceof Error),
    });
  };
