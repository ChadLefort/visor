import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { DEVVM_MISSING } from '@visor/shared/vms/vm-protocol';

import { listVms } from './vm-cli';

afterEach(() => {
  mock.restore();
});

test('nothing runs to list the VMs while devvm isn’t installed', async () => {
  spyOn(Bun, 'which').mockReturnValue(null);

  const spawned = spyOn(Bun, 'spawn');

  await expect(listVms()).rejects.toThrow(DEVVM_MISSING);
  expect(spawned).not.toHaveBeenCalled();
});
