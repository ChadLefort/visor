import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { parseVoiceChoice, saveVoice } from '@/server/speech/chosen-voice';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

test('Visor speaks as GLaDOS until the owner picks HAL 9000, and every device sees the choice', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-voice-choice-'));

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

  expect((await app.dashboard()).speech?.voice).toBe('glados');
  expect((await app.speech.status()).voice).toBe('glados');

  expect(await saveVoice(app.context, { voice: 'hal' })).toBe('hal');
  expect((await app.dashboard()).speech?.voice).toBe('hal');
  expect((await app.speech.status()).voice).toBe('hal');

  expect(await saveVoice(app.context, { voice: 'glados' })).toBe('glados');
  expect(() => parseVoiceChoice({ voice: 'hal9000' })).toThrow('Pick one of Visor’s voices.');
});
