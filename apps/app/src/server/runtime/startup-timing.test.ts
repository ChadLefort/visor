import { expect, test } from 'bun:test';

import {
  parseReadyFlag,
  readyFlagSpawnedAt,
  readyFlagWithTiming,
  startupSummary,
} from './startup-timing';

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

test('each step runs from the one before, with its parts beside it and the exec in the total', () => {
  expect(
    startupSummary({
      steps: [
        ['daemon code', 40.4],
        ['server bundle', 380],
        ['profile', 415.2],
        ['app', 445],
        ['listening', 450],
        ['control socket', 505],
      ],
      parts: { 'login shell': 130, migrations: 2.4, 'sandbox rules': 0.6, 'Pi Durable': 7 },
      beforeExec: 170,
      logged: false,
    }),
  ).toEqual({
    total: 675,
    build: '',
    phases:
      'before exec 170 ms (login shell 130 ms), daemon code 40 ms, server bundle 340 ms, profile 35 ms (migrations 2 ms), app 30 ms (sandbox rules 1 ms, Pi Durable 7 ms), listening 5 ms, control socket 55 ms',
  });
});

test('a start without an exec or a control socket lists only what it did', () => {
  expect(startupSummary({ steps: [['listening', 300.2]], parts: {}, logged: false })).toEqual({
    total: 300,
    build: '',
    phases: 'listening 300 ms',
  });
});

// The launcher reads the login shell itself and says when it spawned the backend.
test('a backend the launcher spawned says how long its process took to start', () => {
  const flag = readyFlagSpawnedAt(FLAG, 1_700_000_000_123.9);

  expect(flag).toBe(`${FLAG}=at1700000000123`);
  expect(parseReadyFlag(FLAG, flag)).toEqual({ ready: true, spawnedAt: 1_700_000_000_123 });
  expect(parseReadyFlag(FLAG, `${FLAG}=at12`)).toEqual({ ready: true });
  expect(
    startupSummary({ steps: [['daemon code', 200.2]], parts: {}, spawned: 180, logged: false }),
  ).toEqual({ total: 380, build: '', phases: 'process start 180 ms, daemon code 200 ms' });
});

// Read from the app's build.json, so a log always says which build wrote it.
test('the start says which build it is', () => {
  expect(
    startupSummary({
      steps: [['daemon code', 200]],
      parts: {},
      build: '0.1.0 (abc123def)',
      logged: false,
    }).build,
  ).toBe(', build 0.1.0 (abc123def)');
});
