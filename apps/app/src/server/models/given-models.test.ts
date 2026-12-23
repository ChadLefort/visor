import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeModel } from './claude-model.fixture';
import { createDiscoveryModelsStore } from './discovery-storage';
import { keepGivenModels } from './given-models';

let agentDir: string;

beforeEach(async () => {
  agentDir = await mkdtemp(join(tmpdir(), 'visor-given-models-'));
});

afterEach(() => rm(agentDir, { recursive: true, force: true }));

it('lists the Claude models it was given beside what Pi saved, and says when they changed', async () => {
  const luna = { ...claudeModel('gpt-6-luna'), provider: 'openai-codex' };

  await Bun.write(
    join(agentDir, 'models-store.json'),
    JSON.stringify({ 'openai-codex': { models: [luna] } }),
  );

  const models = [claudeModel('claude-opus-5-6'), claudeModel('claude-haiku-5-5')];

  expect(await keepGivenModels({ models }, agentDir)).toBe(true);
  expect(await keepGivenModels({ models }, agentDir)).toBe(false);

  const idsOf = async (provider: string) =>
    (await createDiscoveryModelsStore(agentDir).read(provider))?.models.map(({ id }) => id);

  expect(await idsOf('claude-code')).toEqual(['claude-opus-5-6', 'claude-haiku-5-5']);
  expect(await idsOf('openai-codex')).toEqual(['gpt-6-luna']);

  expect(await keepGivenModels({ models: models.slice(0, 1) }, agentDir)).toBe(true);
  expect(await idsOf('claude-code')).toEqual(['claude-opus-5-6']);
});

it('keeps the models in a VM where Pi has never run', async () => {
  const fresh = join(agentDir, '.pi', 'agent');

  expect(await keepGivenModels({ models: [claudeModel('claude-opus-5-6')] }, fresh)).toBe(true);
  expect(await Bun.file(join(fresh, 'models-store.json')).exists()).toBe(true);
});
