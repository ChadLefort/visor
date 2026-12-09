import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createLocalFixture } from '../local.fixture';
import { createBrowserHandoff, createMacBrowserOpener } from './browser-handoff';
import { handleLocalLaunch, LOCAL_LAUNCH_PATH } from './local-launch-route';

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

test('cleans private files and cancels the claim on no-handler or explicit browser execution failure', async () => {
  const application = await browserApplication();

  for (const failure of ['lookup', 'execution']) {
    const f = await createLocalFixture();

    cleanups.push(f.close);

    const claim = await f.auth.issuePrivateClaim();

    f.auth.issuePrivateClaim = async () => claim;

    const openFile = createMacBrowserOpener({
      platform: 'darwin',
      execute: async (command) => {
        if (command === '/usr/bin/osascript' && failure === 'execution') return application;

        throw new Error(failure === 'lookup' ? 'No handler.' : 'Injected execution failure.');
      },
    });

    await expect(
      createBrowserHandoff(f.auth, {
        uid: f.uid,
        directory: join(f.root, 'launches'),
        openFile,
      }),
    ).rejects.toThrow('could not be opened');
    expect(await readdir(join(f.root, 'launches'))).toEqual([]);

    const response = await handleLocalLaunch(
      new Request(`${f.origin}${LOCAL_LAUNCH_PATH}`, {
        method: 'POST',
        headers: {
          host: new URL(f.origin).host,
          origin: f.origin,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ claim: claim.claim }),
      }),
      f.auth,
      f.origin,
    );

    expect(response?.status).toBe(401);
  }
});
