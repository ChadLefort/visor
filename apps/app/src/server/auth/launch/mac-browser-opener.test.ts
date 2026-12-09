import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createMacBrowserOpener } from './mac-browser-opener';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const browserApplication = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-browser-opener-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const application = join(root, 'Fixture Browser.app');

  await mkdir(application);

  return application;
};

test('resolves HTTP(S) metadata and explicitly targets that application, never the HTML association', async () => {
  const application = await browserApplication();
  const calls: { command: string; args: string[] }[] = [];

  const open = createMacBrowserOpener({
    platform: 'darwin',
    execute: async (command, args) => {
      calls.push({ command, args });

      return command === '/usr/bin/osascript' ? `${application}\n` : '';
    },
  });

  await open('/private/fixture/launch.html');
  expect(calls).toHaveLength(2);
  expect(calls[0]?.command).toBe('/usr/bin/osascript');
  expect(calls[0]?.args.slice(0, 3)).toEqual(['-l', 'JavaScript', '-e']);
  expect(calls[0]?.args[3]).toContain('URLForApplicationToOpenURL');
  expect(calls[0]?.args[3]).not.toContain('/private/fixture');
  expect(calls[1]).toEqual({
    command: '/usr/bin/open',
    args: ['-a', application, '/private/fixture/launch.html'],
  });
});

test('rejects missing, relative, malformed and nonexistent browser applications without any fallback', async () => {
  const application = await browserApplication();

  for (const value of [
    '',
    'Editor.app',
    '/usr/bin/vi',
    `${application}\n${application}`,
    `${application}/../Other.app`,
    '/missing/Browser.app',
  ]) {
    let executed = false;

    const open = createMacBrowserOpener({
      platform: 'darwin',
      execute: async (command) => {
        if (command === '/usr/bin/osascript') return value;

        executed = true;

        return '';
      },
    });

    await expect(open('/private/fixture/launch.html')).rejects.toThrow('could not be opened');
    expect(executed).toBe(false);
  }
});
