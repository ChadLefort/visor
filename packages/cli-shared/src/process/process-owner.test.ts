import { expect, it } from 'bun:test';

import { isRunning, readProcesses } from './process-owner';

it('lists every process with its group in one look', async () => {
  const self = (await readProcesses()).find((row) => row.pid === process.pid);

  expect(self?.started).toBeTruthy();
  expect(self?.pgid).toBeGreaterThan(0);
});

it('tells a running process from one that has exited', async () => {
  const child = Bun.spawn(['true']);

  await child.exited;

  expect(isRunning(process.pid)).toBe(true);
  expect(isRunning(child.pid)).toBe(false);
});
