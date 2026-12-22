import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LOCAL_LAUNCH_PATH } from '@visor/shared/auth/backend-sign-in';

import { createLocalFixture } from '../local.fixture';
import { createBrowserHandoff } from './browser-handoff';
import { handleLocalLaunch } from './local-launch-route';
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
