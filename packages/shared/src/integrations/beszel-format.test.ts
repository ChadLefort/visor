import { expect, test } from 'bun:test';

import { formatBytes } from '../bytes';
import {
  BESZEL_FORMAT_CASES,
  formatRate,
  formatUptime,
  formatUsage,
  meterTone,
  niceBytes,
} from './beszel-format';

test('sizes read as Beszel shows them, in the total’s unit', () => {
  for (const { used, total, text } of BESZEL_FORMAT_CASES.usage) {
    expect(formatUsage({ used, total })).toBe(text);
  }

  for (const { bytes, text } of BESZEL_FORMAT_CASES.bytes) expect(formatBytes(bytes)).toBe(text);
});

test('rates and uptime', () => {
  for (const { bytes, text } of BESZEL_FORMAT_CASES.rate) expect(formatRate(bytes)).toBe(text);

  for (const { seconds, text } of BESZEL_FORMAT_CASES.uptime) {
    expect(formatUptime(seconds)).toBe(text);
  }
});

test('a meter turns yellow at 80% and red at 90%', () => {
  for (const { percent, tone } of BESZEL_FORMAT_CASES.tone) expect(meterTone(percent)).toBe(tone);
});

test('a byte axis tops out at a round number', () => {
  for (const { bytes, text } of BESZEL_FORMAT_CASES.niceRate) {
    expect(formatRate(niceBytes(bytes))).toBe(text);
  }
});
