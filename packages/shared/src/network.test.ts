import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { ManagedRequests } from './cli/managed-protocol';
import { isLoopbackAddress, isLoopbackHost, parsePortRange, PortSchema } from './network';
import { SettingsValuesSchema } from './settings/settings';

test('exact IPv4, IPv6 and localhost hosts establish loopback trust', () => {
  for (const host of ['localhost', '127.0.0.1', '::1', '[::1]']) {
    expect(isLoopbackHost(host)).toBe(true);
  }
});

test('aliases, malformed brackets, mapped addresses and non-loopback hosts do not', () => {
  for (const host of [
    '',
    'LOCALHOST',
    'localhost.',
    'evil.localhost',
    'localhost.evil',
    '[localhost]',
    '[127.0.0.1]',
    '[[::1]]',
    '[::1',
    '::1]',
    '::',
    '[::]',
    '::ffff:127.0.0.1',
    '[::ffff:127.0.0.1]',
    '127.0.0.2',
    '127.1',
    '0.0.0.0',
    '10.0.1.1',
    '127.0.0.1:80',
    ' localhost',
  ]) {
    expect(isLoopbackHost(host)).toBe(false);
  }
});

test('managed ranges retain their 1024 floor and settings-only 1000 port cap', () => {
  expect(
    ManagedRequests.start.safeParse({
      workspace: '/fixture',
      services: [],
      portRange: { min: 1024, max: 65_535 },
    }).success,
  ).toBe(true);
  expect(
    ManagedRequests.start.safeParse({
      workspace: '/fixture',
      services: [],
      portRange: { min: 1023, max: 2000 },
    }).success,
  ).toBe(false);

  const settings = z.pick(SettingsValuesSchema, { managedPortRange: true });

  expect(settings.safeParse({ managedPortRange: { min: 45_000, max: 45_999 } }).success).toBe(true);
  expect(settings.safeParse({ managedPortRange: { min: 45_000, max: 46_000 } }).success).toBe(
    false,
  );
});

test('port parsing preserves inclusive bounds and decimal range syntax', () => {
  expect(parsePortRange('1-65535')).toEqual({ min: 1, max: 65_535 });
  expect(parsePortRange('001-001')).toEqual({ min: 1, max: 1 });

  for (const value of ['0-2', '2-1', '1-65536', ' 1-2', '1.5-2', '1', '1-2-3']) {
    expect(parsePortRange(value)).toBeNull();
  }

  for (const value of [0, 65_536, 1.5, Number.NaN]) {
    expect(PortSchema.safeParse(value).success).toBe(false);
  }
});

test("a connection's own machine is loopback in either family, and no other address is", () => {
  for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
    expect(isLoopbackAddress(address)).toBe(true);
  }

  for (const address of ['192.168.1.20', '::ffff:192.168.1.20', '203.0.113.9']) {
    expect(isLoopbackAddress(address)).toBe(false);
  }
});
