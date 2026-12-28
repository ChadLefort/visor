import { expect, it, spyOn, vi } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { runsInVm } from '@visor/shared/vms/vm-models';
import { eventually } from '@visor/testing/eventually.fixture';

import { createFixtureModels } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createApplicationModelCatalog } from './application-model-catalog';
import { createApplicationModelState } from './application-models';
import { writeSlowPackage } from './settings/slow-package.fixture';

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

it("offers a Pi package's models once they load, however long that takes", async () => {
  const config = loadConfig();
  const agentDir = await mkdtemp(join(tmpdir(), 'visor-pi-agent-'));
  const testAgentDir = process.env.PI_CODING_AGENT_DIR;

  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    const slow = await writeSlowPackage(agentDir);

    vi.useFakeTimers();

    const state = createApplicationModelState(config, undefined, async () => config);

    await slow.started;
    vi.advanceTimersByTime(5000);
    await state.whenLoaded();
    vi.useRealTimers();
    expect(state.models.getProvider('subscription')).toBeUndefined();

    slow.finish();
    await eventually(() => state.models.getProvider('subscription'), {
      message: 'The late provider never reached the models.',
    });
  } finally {
    vi.useRealTimers();
    process.env.PI_CODING_AGENT_DIR = testAgentDir;
    await rm(agentDir, { recursive: true, force: true });
  }
});

it("offers a Pi package's late models after a retry of the first load", async () => {
  const config = loadConfig();
  const agentDir = await mkdtemp(join(tmpdir(), 'visor-pi-agent-'));
  const testAgentDir = process.env.PI_CODING_AGENT_DIR;
  const create = spyOn(ModelRuntime, 'create').mockRejectedValueOnce(new Error('Fixture is busy'));

  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    const slow = await writeSlowPackage(agentDir);
    const state = createApplicationModelState(config, undefined, async () => config);

    await state.whenLoaded();
    expect(state.initialized).toBe(false);

    vi.useFakeTimers();

    const retried = state.initialize();

    await slow.started;
    vi.advanceTimersByTime(5000);
    await retried;
    vi.useRealTimers();
    expect(state.models.getProvider('subscription')).toBeUndefined();

    slow.finish();
    await eventually(() => state.models.getProvider('subscription'), {
      message: 'The late provider never reached the models.',
    });
  } finally {
    vi.useRealTimers();
    create.mockRestore();
    process.env.PI_CODING_AGENT_DIR = testAgentDir;
    await rm(agentDir, { recursive: true, force: true });
  }
});

it('knows a Pi package’s provider from the ones Visor and Pi bring', async () => {
  const config = loadConfig();
  const agentDir = await mkdtemp(join(tmpdir(), 'visor-pi-agent-'));
  const testAgentDir = process.env.PI_CODING_AGENT_DIR;

  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    const slow = await writeSlowPackage(agentDir);
    const own = { baseUrl: 'http://127.0.0.1:1', apiKey: 'key', api: 'openai-completions' };

    await writeFile(
      join(agentDir, 'models.json'),
      JSON.stringify({ providers: { 'my-own': { ...own, models: [{ id: 'local' }] } } }),
    );
    slow.finish();

    const state = createApplicationModelState(config, undefined, async () => config);

    await state.whenLoaded();
    expect(state.models.getModel('my-own', 'local')).toBeDefined();
    expect(state.models.getProvider('subscription')).toBeDefined();
    expect(
      ['subscription', 'my-own', 'anthropic', 'claude-code'].filter(state.fromPackage),
    ).toEqual(['subscription']);
  } finally {
    process.env.PI_CODING_AGENT_DIR = testAgentDir;
    await rm(agentDir, { recursive: true, force: true });
  }
});

it('marks the models of a Pi package in the picker, so a VM isn’t offered them', async () => {
  const fixture = createFixtureModels();
  const config = loadConfig();
  const state = createApplicationModelState(config, fixture.options, async () => config);

  const offered = async (fromPackage: boolean) => {
    const catalog = createApplicationModelCatalog({
      state: Object.create(state, { fromPackage: { value: () => fromPackage } }) as typeof state,
      favoriteRepository: { read: async () => [], set: async () => [] },
      chosenModels: { read: async () => ({}), write: async () => {} },
    } as unknown as Parameters<typeof createApplicationModelCatalog>[0]);

    const { models } = await catalog.availableModels();

    return { listed: models.length, inVm: models.filter(runsInVm).length };
  };

  expect(await offered(false)).toEqual({ listed: 1, inVm: 1 });
  expect(await offered(true)).toEqual({ listed: 1, inVm: 0 });
});
