import { expect, test } from 'bun:test';

import {
  formatBytes,
  formatRate,
  formatUptime,
  formatUsage,
  meterTone,
  niceBytes,
} from './beszel-format';

const GIB = 1024 ** 3;

test('sizes read as Beszel shows them, in the total’s unit', () => {
  expect(formatUsage({ used: 11.5 * GIB, total: 16 * GIB })).toBe('11.5 of 16 GB');
  expect(formatUsage({ used: 205.4 * GIB, total: 254 * GIB })).toBe('205 of 254 GB');
  expect(formatUsage({ used: 900 * GIB, total: 1900 * GIB })).toBe('0.9 of 1.9 TB');
  expect(formatUsage({ used: 0.3 * GIB, total: 0.42 * GIB })).toBe('307 of 430 MB');
  expect(formatBytes(2150 * 1024 ** 2)).toBe('2.1 GB');
  expect(formatBytes(0)).toBe('0 B');
  expect(formatBytes(1000)).toBe('1 KB');
});

test('rates and uptime', () => {
  expect(formatRate(1.4 * 1024 ** 2)).toBe('1.4 MB/s');
  expect(formatRate(380_000)).toBe('371 KB/s');
  expect(formatUptime(41 * 86_400 + 5)).toBe('Up 41 days');
  expect(formatUptime(86_400)).toBe('Up 1 day');
  expect(formatUptime(2 * 3600)).toBe('Up 2 hours');
  expect(formatUptime(30)).toBe('Up 1 minute');
});

test('a meter turns yellow at 80% and red at 90%', () => {
  expect([79.9, 80, 89.9, 90].map(meterTone)).toEqual(['normal', 'warning', 'warning', 'danger']);
});

test('a byte axis tops out at a round number', () => {
  expect(formatRate(niceBytes(1.4 * 1024 ** 2))).toBe('2 MB/s');
  expect(formatRate(niceBytes(3.1 * 1024 ** 2))).toBe('4 MB/s');
  expect(formatRate(niceBytes(610_000))).toBe('800 KB/s');
  expect(niceBytes(0)).toBe(1);
});
