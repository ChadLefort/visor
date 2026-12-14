import { expect, test } from 'bun:test';

import { formatBytes } from '../bytes';
import {
  cpuDetail,
  formatContainerCpu,
  formatRate,
  formatTemperature,
  formatUsage,
  isContainerStopped,
  meterTone,
  niceBytes,
  serverFacts,
  shortImage,
  statusText,
  statusUptimeSeconds,
  summarizeTemperatures,
  swapMeter,
  temperatureCeiling,
  temperatureTone,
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

test('temperatures turn yellow at 70 °C and red at 85 °C, and group noisy sensors into zones', () => {
  for (const { celsius, tone } of cases.temperatureTone) {
    expect<string>(temperatureTone(celsius)).toBe(tone);
  }

  for (const { values, ceiling } of cases.temperatureCeiling) {
    expect(temperatureCeiling(values)).toBe(ceiling);
  }

  for (const item of cases.thermalZones) {
    expect(summarizeTemperatures(item.sensors)).toEqual({
      grouped: item.grouped,
      total: item.total,
      zones: item.zones,
    });
  }

  expect(summarizeTemperatures([])).toEqual({ grouped: false, total: 0, zones: [] });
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

test('docker container image names, CPU, temperatures and status durations format consistently', () => {
  expect(formatTemperature(52.6)).toBe('53 °C');
  expect(formatContainerCpu(0.42)).toBe('0.4%');
  expect(formatContainerCpu(12.4)).toBe('12%');
  expect(shortImage('docker.io/library/postgres:16-alpine')).toBe('postgres:16-alpine');
  expect(shortImage('ghcr.io/immich-app/immich-server:release')).toBe(
    'ghcr.io/immich-app/immich-server:release',
  );
  expect(statusUptimeSeconds('Up 12 days (healthy)')).toBe(12 * 86_400);
  expect(statusUptimeSeconds('Up an hour')).toBe(3600);
  expect(statusUptimeSeconds('Up Less than a second')).toBe(30);
  expect(statusUptimeSeconds('Exited (1) 2 hours ago')).toBe(-1);
  expect(isContainerStopped('Exited (0) 3 days ago')).toBe(true);
  expect(isContainerStopped('Up 4 hours (healthy)')).toBe(false);
});
