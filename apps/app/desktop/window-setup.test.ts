import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import type { BackendClient } from '../src/server/local-backend/control';
import { prepareDesktopWindow } from './window-setup';

const temporary = temporaryDirectories('visor-window-setup-');

const settings = (root: string, values: Record<string, unknown>) =>
  writeFile(join(root, 'local.json'), JSON.stringify({ version: 1, settings: values }));

const none = async () => undefined;

test('the window opens for the address a running backend answers at', async () => {
  const root = await temporary();

  await settings(root, { origin: 'http://127.0.0.1:4100' });

  const running = async () => ({ origin: 'http://127.0.0.1:4200' }) as BackendClient;
  const setup = await prepareDesktopWindow(root, running);

  expect(setup.origin).toBe('http://127.0.0.1:4200');
  expect(setup.running).toBe(true);
});

test("with none running, the window opens for the profile's address, or a new profile's", async () => {
  const root = await temporary();

  expect((await prepareDesktopWindow(root, none)).origin).toBe('http://127.0.0.1:3141');

  await settings(root, { origin: 'http://127.0.0.1:4100', instanceName: 'Desk' });

  const setup = await prepareDesktopWindow(root, none);

  expect(setup.origin).toBe('http://127.0.0.1:4100');
  expect(setup.running).toBe(false);
  expect(setup.name).toBe('Desk');
});

test('an address past loopback or without its own port is no answer', async () => {
  const root = await temporary();

  for (const origin of ['http://192.168.1.5:4100', 'https://127.0.0.1:4100', 'http://127.0.0.1']) {
    await settings(root, { origin });
    expect((await prepareDesktopWindow(root, none)).origin).toBe('http://127.0.0.1:3141');
  }
});
