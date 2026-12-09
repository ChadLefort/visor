import { expect, test } from 'bun:test';

import { parseReadyFlag, readyFlagSpawnedAt, readyFlagWithTiming } from './ready-flag';

const FLAG = '--owner-environment-ready';

test('the ready flag carries only the times before the exec, as whole milliseconds', () => {
  const flag = readyFlagWithTiming(FLAG, 812.6);

  expect(flag).toMatch(/^--owner-environment-ready=\d+:813$/);
  expect(parseReadyFlag(FLAG, flag)).toMatchObject({ ready: true, shellMs: 813 });
});

test('a bare or malformed ready flag still skips the login shell, without times', () => {
  expect(parseReadyFlag(FLAG, FLAG)).toEqual({ ready: true });
  expect(parseReadyFlag(FLAG, `${FLAG}=/Users/owner:1`)).toEqual({ ready: true });
  expect(parseReadyFlag(FLAG, `${FLAG}=12345678:1`)).toEqual({ ready: true });
  expect(parseReadyFlag(FLAG, '--root')).toEqual({ ready: false });
  expect(parseReadyFlag(FLAG, undefined)).toEqual({ ready: false });
});

test("the launcher's ready flag carries when it spawned the backend", () => {
  const flag = readyFlagSpawnedAt(FLAG, 1_700_000_000_123.9);

  expect(flag).toBe(`${FLAG}=at1700000000123`);
  expect(parseReadyFlag(FLAG, flag)).toEqual({ ready: true, spawnedAt: 1_700_000_000_123 });
  expect(parseReadyFlag(FLAG, `${FLAG}=at12`)).toEqual({ ready: true });
});
