import { expect, it } from 'bun:test';

import { createFixtureModels } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { createApplicationModelState } from './application-models';

it('does not replace the Harness model view on failed initialization and allows a safe retry', async () => {
  const fixture = createFixtureModels();
  let available = false;

  const config = loadConfig();

  const state = await createApplicationModelState(
    config,
    {
      ...fixture.options,
      createRuntime: async (options) => {
        if (!available) throw new Error('Fixture credentials unavailable');

        if (!fixture.options.createRuntime) throw new Error('Missing fixture runtime');

        return fixture.options.createRuntime(options);
      },
    },
    async () => config,
  );

  const initialModels = state.models;

  await expect(state.initialize()).rejects.toThrow('Unable to initialize the Pi model runtime');
  expect(state.initialized).toBe(false);
  expect(state.models).toBe(initialModels);
  expect(state.runtimeModels.getProvider('fixture')).toBeUndefined();

  available = true;
  await state.initialize();

  expect(state.initialized).toBe(true);
  expect(state.models).not.toBe(initialModels);
  expect(state.runtimeModels.getModel('fixture', 'fixture')).toBeDefined();
  expect(fixture.faux.state.callCount).toBe(0);
});

it('still offers the other models when the default model is missing', async () => {
  const fixture = createFixtureModels();

  const config = loadConfig();

  const state = await createApplicationModelState(
    config,
    {
      ...fixture.options,
      readGlobalSettings: () => ({ defaultProvider: 'fixture', defaultModel: 'missing' }),
    },
    async () => config,
  );

  await state.initialize();

  expect(state.initialized).toBe(true);
  expect((await state.availableModels()).map((model) => model.id)).toEqual(['fixture']);
  await expect(state.initialAgentSettings()).rejects.toThrow(
    'The configured model is not registered.',
  );
});
