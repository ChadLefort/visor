import { expect, it } from 'bun:test';

import { descendants, parseMemory, parseProcesses } from './process-list';

it('counts the processes under one, however deep, and not the one itself', () => {
  const processes = parseProcesses(
    '  10 1 0:01.00 bun\n  11 10 0:02.50 Google Chrome\n  12 11 1:00.25 Helper\n  13 1 9:00.00 zsh\n',
  );

  expect(descendants(10, processes).map(({ pid, cpuMs }) => [pid, cpuMs])).toEqual([
    [11, 2500],
    [12, 60_250],
  ]);
});

it("reads each process's memory in top's units", () => {
  expect([...parseMemory('PID  MEM\n11   120M+\n12   3072K\n13   1G-\n')]).toEqual([
    [11, 120 * 1024 ** 2],
    [12, 3 * 1024 ** 2],
    [13, 1024 ** 3],
  ]);
});
