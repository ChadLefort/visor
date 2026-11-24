import { expect, test } from 'bun:test';

import type { LogRecord } from '@logtape/logtape';

import { errorReportSink } from './log-sink';
import type { Report } from './reporter';

const record = (level: LogRecord['level'], properties: Record<string, unknown>): LogRecord => ({
  category: ['visor', 'http'],
  level,
  message: ['GET /api/x failed with ', 'Error', ''],
  rawMessage: '{route} failed with {kind}',
  timestamp: 0,
  properties,
});

const sunk = (...records: LogRecord[]) => {
  const reports: Report[] = [];

  const sink = errorReportSink({
    apply: async () => {},
    capture: (report) => reports.push(report),
  });

  for (const next of records) sink(next);

  return reports;
};

test('errors and fatal records are reported with their template and Error, never their values', () => {
  const error = new Error('boom');

  expect(
    sunk(record('error', { route: '/api/x?token=1', error }), record('fatal', { kind: 'secret' })),
  ).toEqual([
    {
      category: 'visor.http',
      level: 'error',
      template: '{route} failed with {kind}',
      error,
    },
    {
      category: 'visor.http',
      level: 'fatal',
      template: '{route} failed with {kind}',
      error: undefined,
    },
  ]);
});

test('lower levels are not reported', () => {
  expect(sunk(record('warning', {}), record('info', {}), record('debug', {}))).toEqual([]);
});
