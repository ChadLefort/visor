import { expect, test } from 'bun:test';

import { PICKED_AT, vmAt, VMS_LOOP, VMS_REST, vmStepAt } from './vms-timeline';

test('nothing runs in the VM before it is picked and ready', () => {
  for (let t = 0; t < VMS_LOOP; t += 0.05) {
    const { setup, work } = vmAt(t);

    if (t < PICKED_AT) expect(setup).toBeUndefined();

    if (t < PICKED_AT || setup) expect(work).toEqual([]);
  }
});

test('the commits come back only after the agent has made them', () => {
  for (let t = 0; t < VMS_LOOP; t += 0.05) {
    const { back, work } = vmAt(t);

    if (back) expect(work.at(-1)?.run).toBe('git commit');
  }

  expect(vmAt(VMS_REST).back).toBe(true);
});

test('each step stays up long enough to read, in order', () => {
  const shown = new Map<string, number>();

  for (let t = 0; t < VMS_LOOP; t += 0.05) {
    const { mark, told } = vmStepAt(t);

    shown.set(`${mark} ${told}`, (shown.get(`${mark} ${told}`) ?? 0) + 0.05);
  }

  expect([...shown.keys()].map((line) => line.split(' ')[0])).toEqual([
    'New',
    'Making',
    'Installing',
    'At',
    'Bring',
    'Done',
  ]);

  for (const [line, time] of shown) expect(time).toBeGreaterThan(line.split(' ').length / 6);
});
