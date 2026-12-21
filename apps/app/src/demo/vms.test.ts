import { describe, expect, test } from 'bun:test';

import { createDemoVms } from './vms';

describe('createDemoVms', () => {
  test('lists, creates, starts, stops, fetches, and removes fixture VMs', async () => {
    const vms = createDemoVms('/tmp/demo-home');
    const initial = await vms.list();

    expect(initial.length).toBeGreaterThanOrEqual(3);
    expect(initial.some((vm) => vm.clone && vm.running)).toBe(true);

    const created = await vms.create({ name: 'extra-vm', network: 'allowlist' });

    expect(created.name).toBe('extra-vm');
    expect(created.running).toBe(true);

    expect(await vms.act('stop', created.folder)).toEqual({ stopped: true });
    expect((await vms.list()).find((vm) => vm.folder === created.folder)?.running).toBe(false);

    const started = await vms.act('start', created.folder);

    expect(started).toMatchObject({ name: 'extra-vm', running: true });

    const first = initial[0];

    if (!first) throw new Error('Expected at least one fixture VM.');

    const fetched = await vms.act('fetch', first.folder);

    expect(fetched).toMatchObject({
      branches: expect.arrayContaining([expect.objectContaining({ name: 'fix/login-redirect' })]),
    });

    expect(await vms.act('remove', created.folder)).toEqual({ removed: true });
    expect((await vms.list()).some((vm) => vm.folder === created.folder)).toBe(false);
  });
});
