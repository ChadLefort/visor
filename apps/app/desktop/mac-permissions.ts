import { basename, dirname } from 'node:path';

import { MAC_PERMISSION_INFO } from '@visor/shared/setup/setup';
import type { MacPermission } from '@visor/shared/setup/setup';

import type { MacPermissionAction } from '../src/desktop/mac-permissions';

const runOpen = async (args: string[]) => {
  const child = Bun.spawn(['/usr/bin/open', ...args], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
  });

  if ((await child.exited) !== 0) throw new Error('macOS could not open this item. Try again.');
};

export const openSettingsPane = (permission: MacPermission, open = runOpen) =>
  open([MAC_PERMISSION_INFO[permission].pane]);

const appBundle = (executable: string) => {
  const binaries = dirname(executable);
  const contents = dirname(binaries);
  const app = dirname(contents);

  if (
    basename(binaries) !== 'MacOS' ||
    basename(contents) !== 'Contents' ||
    !app.endsWith('.app')
  ) {
    throw new Error('Open the installed Visor app to show it in Finder.');
  }

  return app;
};

export const createMacPermissions =
  (requestNetwork: (() => void) | undefined, executable = process.execPath, open = runOpen) =>
  async (input: MacPermissionAction) => {
    if (input.action === 'network') {
      if (!requestNetwork) {
        throw new Error('Local Network requests are unavailable. Reopen Visor and try again.');
      }

      requestNetwork();

      return;
    }

    if (input.action === 'reveal') {
      await open(['-R', appBundle(executable)]);

      return;
    }

    await openSettingsPane(input.permission, open);
  };
