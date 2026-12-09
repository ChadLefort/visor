import { expect, test } from 'bun:test';

import { formatBytes } from '../bytes';
import {
  cpuDetail,
  formatRate,
  formatUsage,
  meterTone,
  niceBytes,
  serverFacts,
  statusText,
  swapMeter,
} from './beszel-format';
import cases from './beszel-format.fixtures.json';
import { ServerStatusSchema } from './beszel-system';

test('sizes read as Beszel shows them, in the total’s unit', () => {
  for (const { used, total, text } of cases.usage) {
    expect(formatUsage({ used, total })).toBe(text);
  }

  for (const { bytes, text } of cases.bytes) expect(formatBytes(bytes)).toBe(text);
});

test('rates and uptime', () => {
  for (const { bytes, text } of cases.rate) expect(formatRate(bytes)).toBe(text);

  for (const { seconds, text } of cases.uptime) {
    expect(statusText({ status: 'up', uptime: seconds })).toBe(text);
  }
});

test('an up system reads as its uptime, and any other as its status', () => {
  for (const { status, uptime, text } of cases.status) {
    expect(statusText({ status: ServerStatusSchema.parse(status), uptime })).toBe(text);
  }
});

test('a meter turns yellow at 80% and red at 90%', () => {
  for (const { percent, tone } of cases.tone) expect(meterTone(percent)).toBe(tone);
});

test('a byte axis tops out at a round number', () => {
  for (const { bytes, text } of cases.niceRate) {
    expect(formatRate(niceBytes(bytes))).toBe(text);
  }
});

test('a system reads as its cores, load and facts, one core said as one', () => {
  expect(cpuDetail({ cores: 1, load: [0.42, 0.3, 0.2] })).toBe('1 core · load 0.4');
  expect(cpuDetail({ cores: 4 })).toBe('4 cores');
  expect(cpuDetail({})).toBe('');
  expect(
    serverFacts({
      os: 'Ubuntu 24.04',
      cores: 4,
      memory: { used: 0, total: 1000 },
      agent: '0.21.1',
    }),
  ).toBe('Ubuntu 24.04 · 4 cores · 1 KB · Beszel agent 0.21.1');
});

test('swap shows only on a system that has some', () => {
  expect(swapMeter({ swap: { used: 1024, total: 4096 } })).toEqual({
    percent: 25,
    detail: '1 of 4 KB',
  });
  expect(swapMeter({ swap: { used: 0, total: 0 } })).toBeUndefined();
  expect(swapMeter({})).toBeUndefined();
});
