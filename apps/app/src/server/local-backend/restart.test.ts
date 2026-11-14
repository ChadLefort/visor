import { expect, test } from 'bun:test';

import { createBackendRestart } from './restart';

test('restart requires the current boot and schedules once, replacing only after drain', async () => {
  const events: string[] = [];
  const scheduled: (() => Promise<void>)[] = [];
  let available = false;

  const restart = createBackendRestart({
    available: () => available,
    close: async () => {
      events.push('closed');
    },
    replace: () => {
      events.push('replaced');
    },
    schedule: (run) => scheduled.push(run),
  });

  const boot = restart.status().bootId;

  expect(() => restart.request(boot)).toThrow('unavailable');
  available = true;
  expect(() => restart.request('old-boot')).toThrow('changed');
  expect(scheduled).toHaveLength(0);
  expect(restart.request(boot).restarting).toBe(true);
  restart.request(boot);
  expect(scheduled).toHaveLength(1);
  expect(events).toEqual([]);
  await scheduled[0]!();
  expect(events).toEqual(['closed', 'replaced']);
});

test('a failed drain never replaces the backend or retries shutdown', async () => {
  const scheduled: (() => Promise<void>)[] = [];
  let replaced = false;

  const restart = createBackendRestart({
    available: () => true,
    close: async () => {
      throw new Error('fixture failure');
    },
    replace: () => {
      replaced = true;
    },
    schedule: (run) => scheduled.push(run),
  });

  restart.request(restart.status().bootId);
  await scheduled[0]!();
  expect(replaced).toBe(false);
  expect(restart.status().error).toContain('could not restart safely');
  restart.request(restart.status().bootId);
  expect(scheduled).toHaveLength(1);
});

test('a drained backend that cannot replace itself exits non-zero instead of lingering', async () => {
  const scheduled: (() => Promise<void>)[] = [];
  const exits: number[] = [];

  const restart = createBackendRestart({
    available: () => true,
    close: async () => {},
    replace: () => {
      throw new Error('fixture execve failure');
    },
    schedule: (run) => scheduled.push(run),
    exit: (code) => exits.push(code),
  });

  restart.request(restart.status().bootId);
  await scheduled[0]!();
  expect(exits).toEqual([1]);
});
