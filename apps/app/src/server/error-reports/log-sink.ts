import type { LogRecord, Sink } from '@logtape/logtape';

import type { ErrorReporter } from './reporter';

const templateOf = ({ rawMessage }: LogRecord) =>
  typeof rawMessage === 'string' ? rawMessage : rawMessage.join('{}');

const TAGS = ['model', 'provider'] as const;

// Sends only rawMessage template, Error, and model/provider tags so interpolated values never leak.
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
