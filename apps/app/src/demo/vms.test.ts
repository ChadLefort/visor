import { describe, expect, test } from 'bun:test';

import { createDemoVms } from './vms';

describe('createDemoVms', () => {
  test('lists, starts, stops, fetches, and removes fixture VMs', async () => {
    const vms = createDemoVms('/tmp/demo-home');
    const initial = await vms.list();

    expect(initial.length).toBeGreaterThanOrEqual(3);
    expect(initial.some((vm) => vm.clone && vm.running)).toBe(true);

    const first = initial[0];

    if (!first) throw new Error('Expected at least one fixture VM.');

    expect(await vms.act('stop', first.folder)).toEqual({ stopped: true });
    expect((await vms.list()).find((vm) => vm.folder === first.folder)?.running).toBe(false);
    expect(await vms.act('start', first.folder)).toMatchObject({ running: true });

    const fetched = await vms.act('fetch', first.folder);

    expect(fetched).toMatchObject({
      branches: expect.arrayContaining([expect.objectContaining({ name: 'fix/login-redirect' })]),
    });

    expect(await vms.act('remove', first.folder)).toEqual({ removed: true });
    expect((await vms.list()).some((vm) => vm.folder === first.folder)).toBe(false);
  });
});
