import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { parseListen, saveListen } from '~/server/speech/listen';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

test('Listen starts off, and the saved choice reaches every device through the dashboard', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-listen-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  expect((await app.dashboard()).speech?.listen).toBe(false);
  expect(await saveListen(app.context, { enabled: true })).toBe(true);
  expect((await app.dashboard()).speech?.listen).toBe(true);
  expect(await saveListen(app.context, { enabled: false })).toBe(false);
  expect(() => parseListen({ enabled: 'yes' })).toThrow('Say whether Listen is on.');
});
