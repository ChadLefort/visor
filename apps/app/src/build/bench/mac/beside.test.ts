import { expect, it } from 'bun:test';

import { measured } from '../metrics';
import { formatInteractionsBeside } from './beside';
import { descendants, parseMemory, parseProcesses } from './process-tree';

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

it('sets each interaction on the Mac beside the same one on the web', () => {
  const report = formatInteractionsBeside([
    measured('mac step', 'mac: click todos to content', 300),
    measured('mac step', 'mac: click jira to content', 500),
    measured('mac step', 'mac: web page switch time', 90),
  ]);

  const row = (name: string) => report.split('\n').find((line) => line.startsWith(name));

  expect(row('switch pages')).toMatch(/400\.0 ms\s+90\.0 ms$/);
  expect(row('memory after browsing')).toMatch(/-\s+-$/);
});
