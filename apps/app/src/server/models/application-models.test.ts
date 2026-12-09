import { expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFixtureModels } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createApplicationModelState } from './application-models';

it('does not replace the Harness model view on failed initialization and allows a safe retry', async () => {
  const fixture = createFixtureModels();
  let available = false;

  const config = loadConfig();

  const state = createApplicationModelState(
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

  await state.ready;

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

  const state = createApplicationModelState(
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

it("loads Pi's models behind ready, and readers wait for them", async () => {
  const fixture = createFixtureModels();
  const config = loadConfig();
  const events: string[] = [];
  let release = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const state = createApplicationModelState(
    config,
    {
      ...fixture.options,
      createRuntime: async (options) => {
        await gate;
        events.push('loaded');

        if (!fixture.options.createRuntime) throw new Error('Missing fixture runtime');

        return fixture.options.createRuntime(options);
      },
    },
    async () => config,
  );

  const available = state.availableModels('fixture').then((models) => {
    events.push('answered');

    return models;
  });

  expect(state.initialized).toBe(false);
  release();

  expect((await available).map((model) => model.id)).toContain('fixture');
  expect(events).toEqual(['loaded', 'answered']);
  expect(state.initialized).toBe(true);
});

it('starts on the first model with a working login when neither Settings nor Pi has a default', async () => {
  const fixture = createFixtureModels();
  const config = loadConfig();

  const state = createApplicationModelState(
    config,
    { ...fixture.options, readGlobalSettings: () => ({}) },
    async () => config,
  );

  expect(await state.initialAgentSettings()).toMatchObject({
    provider: 'fixture',
    modelId: 'fixture',
  });
  expect(await state.defaultModel()).toEqual({ provider: 'fixture', modelId: 'fixture' });
});

it("loads Pi's models again once pi install changes Pi's packages, and only then", async () => {
  const fixture = createFixtureModels();
  const config = loadConfig();
  const agentDir = await mkdtemp(join(tmpdir(), 'visor-pi-agent-'));
  const testAgentDir = process.env.PI_CODING_AGENT_DIR;
  let loads = 0;

  const listPackages = (packages: string[]) =>
    writeFile(join(agentDir, 'settings.json'), JSON.stringify({ packages }));

  process.env.PI_CODING_AGENT_DIR = agentDir;
  await listPackages([]);

  const state = createApplicationModelState(
    config,
    {
      ...fixture.options,
      createRuntime: async (options) => {
        loads += 1;

        if (!fixture.options.createRuntime) throw new Error('Missing fixture runtime');

        return fixture.options.createRuntime(options);
      },
    },
    async () => config,
  );

  try {
    await state.whenLoaded();
    await state.whenLoaded();
    expect(loads).toBe(1);

    await listPackages(['git:github.com/earendil-works/pi-claude-code']);
    await state.whenLoaded();
    await state.whenLoaded();
    expect(loads).toBe(2);
    expect(state.initialized).toBe(true);
  } finally {
    process.env.PI_CODING_AGENT_DIR = testAgentDir;
    await rm(agentDir, { recursive: true, force: true });
  }
});
