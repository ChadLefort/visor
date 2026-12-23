import { expect, test } from 'bun:test';

import { vmAt, VMS_LOOP, VMS_REST, vmStepAt } from './vms-timeline';

const times = Array.from({ length: VMS_LOOP / 0.05 }, (_, step) => step * 0.05);

test('nothing runs in the VM before it is picked and ready', () => {
  const picked = times.findIndex((t) => vmAt(t).setup);

  expect(picked).toBeGreaterThan(0);

  for (const [step, t] of times.entries()) {
    const { setup, work } = vmAt(t);

    if (step < picked || setup) expect(work).toEqual([]);
  }
});

test('the commits come back only after the agent has made them', () => {
  for (const t of times) {
    const { back, work } = vmAt(t);

    if (back) expect(work.at(-1)?.run).toBe('git commit');
  }

  expect(vmAt(VMS_REST).back).toBe(true);
});

test('each step stays up long enough to read, in order', () => {
  const shown = new Map<string, number>();

  for (const t of times) {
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
