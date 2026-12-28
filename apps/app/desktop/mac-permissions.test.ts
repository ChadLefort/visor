import { expect, test } from 'bun:test';

import { MAC_PERMISSIONS } from '@visor/shared/setup/setup';

import { createMacPermissions } from './mac-permissions';

test('permission actions open a settings pane each and reveal the running app, without granting access', async () => {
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

  for (const permission of MAC_PERMISSIONS) {
    await action({ action: 'open', permission });
  }

  await action({ action: 'reveal' });
  await action({ action: 'network' });
  expect(calls).toHaveLength(MAC_PERMISSIONS.length + 1);
  expect(new Set(calls.slice(0, -1).flat()).size).toBe(MAC_PERMISSIONS.length);
  expect(
    calls
      .slice(0, -1)
      .every(
        ([url, ...rest]) => rest.length === 0 && url?.startsWith('x-apple.systempreferences:'),
      ),
  ).toBe(true);
  expect(calls.at(-1)).toEqual(['-R', '/Users/fixture/Applications/Visor.app']);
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
