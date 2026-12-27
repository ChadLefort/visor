import { afterEach, expect, test } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { claudeCodeModels, installFakeClaude, NEWER_CLAUDE_MODEL } from './claude-code.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

test('signing in to Claude Code lists the models it offers now, in setup and in pickers', async () => {
  const claude = await installFakeClaude();

  cleanups.push(claude.close);
  await claude.signIn(false);

  const app = await openFixtureApplication({
    config: loadConfig(),
    storage: new MemoryStorage(),
    modelOptions: claudeCodeModels,
  });

  cleanups.push(app.close);

  const offered = async () => {
    const { models } = await app.setup.models.status();

    return models.flatMap(({ provider, id }) => (provider === 'claude-code' ? [id] : []));
  };

  expect(await offered()).toEqual([]);
  expect(await claude.count('models')).toBe(0);

  await claude.signIn(true);

  expect(await offered()).toContain(NEWER_CLAUDE_MODEL);
  expect((await app.models.availableModels()).models.map(({ id }) => id)).toContain(
    NEWER_CLAUDE_MODEL,
  );

  await offered();
  expect(await claude.count('models')).toBe(1);
});
