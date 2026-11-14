import { expect, test } from 'bun:test';

import { createMacPermissions } from './mac-permissions';

test('permission actions use exact settings panes and reveal the running app, without granting access', async () => {
  const calls: string[][] = [];
  let networks = 0;

  const action = createMacPermissions(
    () => {
      networks += 1;
    },
    '/Users/fixture/Applications/Visor.app/Contents/MacOS/bun',
    async (args) => {
      calls.push(args);
    },
  );

  expect(calls).toEqual([]);
  expect(networks).toBe(0);

  for (const permission of [
    'notifications',
    'app-management',
    'local-network',
    'full-disk',
    'accessibility',
  ] as const) {
    await action({ action: 'open', permission });
  }

  await action({ action: 'reveal' });
  await action({ action: 'network' });
  expect(calls).toEqual([
    ['x-apple.systempreferences:com.apple.Notifications-Settings.extension'],
    ['x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles'],
    ['x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork'],
    ['x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'],
    ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'],
    ['-R', '/Users/fixture/Applications/Visor.app'],
  ]);
  expect(networks).toBe(1);
});

test('missing app bundles and native helpers report failure rather than claim success', async () => {
  const action = createMacPermissions(undefined, '/usr/local/bin/bun', async () => {});

  await expect(action({ action: 'reveal' })).rejects.toThrow('installed Visor app');
  await expect(action({ action: 'network' })).rejects.toThrow('unavailable');

  const failed = createMacPermissions(
    undefined,
    '/Applications/Visor.app/Contents/MacOS/bun',
    async () => {
      throw new Error('Could not open');
    },
  );

  await expect(failed({ action: 'open', permission: 'full-disk' })).rejects.toThrow(
    'Could not open',
  );
});
