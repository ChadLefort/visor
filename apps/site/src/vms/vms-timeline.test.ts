import { expect, test } from 'bun:test';

import { BACK_AT, PICKED_AT, vmAt, VMS_LOOP, VMS_REST } from './vms-timeline';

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

  expect(vmAt(BACK_AT).back).toBe(true);
  expect(vmAt(VMS_REST).back).toBe(true);
});
