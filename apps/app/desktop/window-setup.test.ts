import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BackendClient } from '../src/server/local-backend/control';
import { prepareDesktopWindow } from './window-setup';

const withProfile = async (run: (root: string) => Promise<void>) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-window-setup-'));

  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

const settings = (root: string, values: Record<string, unknown>) =>
  writeFile(join(root, 'local.json'), JSON.stringify({ version: 1, settings: values }));

const none = async () => undefined;

test('the window opens for the address a running backend answers at', async () => {
  await withProfile(async (root) => {
    await settings(root, { origin: 'http://127.0.0.1:4100' });

    const running = async () => ({ origin: 'http://127.0.0.1:4200' }) as BackendClient;
    const setup = await prepareDesktopWindow(root, running);

    expect(setup.origin).toBe('http://127.0.0.1:4200');
    expect(setup.running).toBe(true);
  });
});

test("with none running, the window opens for the profile's address, or a new profile's", async () => {
  await withProfile(async (root) => {
    expect((await prepareDesktopWindow(root, none)).origin).toBe('http://127.0.0.1:3141');

    await settings(root, { origin: 'http://127.0.0.1:4100', instanceName: 'Desk' });

    const setup = await prepareDesktopWindow(root, none);

    expect(setup.origin).toBe('http://127.0.0.1:4100');
    expect(setup.running).toBe(false);
    expect(setup.name).toBe('Desk');
  });
});

// The desktop's page is only ever on its private loopback address.
test('an address past loopback or without its own port is no answer', async () => {
  await withProfile(async (root) => {
    for (const origin of [
      'http://192.168.1.5:4100',
      'https://127.0.0.1:4100',
      'http://127.0.0.1',
    ]) {
      await settings(root, { origin });
      expect((await prepareDesktopWindow(root, none)).origin).toBe('http://127.0.0.1:3141');
    }
  });
});

// The first launch after an update opens before the backend splits the old settings file.
test("before the backend first splits a profile's settings, the window opens at the address the old file names", async () => {
  await withProfile(async (root) => {
    await writeFile(
      join(root, 'config.json'),
      JSON.stringify({
        version: 1,
        settings: { origin: 'http://127.0.0.1:4100', instanceName: 'Desk' },
      }),
    );

    const setup = await prepareDesktopWindow(root, none);

    expect(setup.origin).toBe('http://127.0.0.1:4100');
    expect(setup.name).toBe('Desk');
  });
});
