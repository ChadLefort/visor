import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createRegistry,
  defineExtension,
  defineTool,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { obj } from '@earendil-works/pi-schema';
import {
  offeredByVisor,
  TOOL_CATALOG,
  TOOL_NAMES,
  toolInfo,
} from '@visor/shared/tools/tool-catalog';

import { nothingToAddTool } from '~/server/chats/nothing-to-add-tool';

import { createFixtureModels, openFixtureApplication } from './application.fixture';
import { loadConfig } from './config.fixture';
import { installExtensions, toolCatalog } from './tool-settings';

const tool = (name: string) =>
  defineTool({
    name,
    description: `The ${name} tool. More detail.`,
    parameters: obj({}),
    execute: async () => ({ output: [] }),
  });

const extensions = [
  defineExtension({ name: 'one', tools: [tool('read'), tool('bash')] }),
  defineExtension({ name: 'two', tools: [tool('stage'), tool('web_search')] }),
  defineExtension({ name: 'three', tools: [tool('tool_search')] }),
];

const offered = (registry: ReturnType<typeof createRegistry>) =>
  registry
    .snapshot()
    .tools()
    .map((item) => item.tool.name);

it('leaves turned-off tools out, keeps required ones and brings them back on save', () => {
  const registry = createRegistry();

  installExtensions(registry, extensions, ['bash', 'web_search', 'stage', 'tool_search']);
  expect(offered(registry)).toEqual(['read', 'stage', 'tool_search']);

  installExtensions(registry, extensions, []);
  expect(offered(registry)).toEqual(['read', 'bash', 'stage', 'web_search', 'tool_search']);
  expect(registry.snapshot().installed()).toHaveLength(3);

  installExtensions(registry, extensions.slice(0, 2), []);
  expect(
    registry
      .snapshot()
      .installed()
      .map((extension) => extension.name),
  ).toEqual(['one', 'two']);
});

it('ignores a turned-off tool Visor no longer has', () => {
  const registry = createRegistry();

  installExtensions(registry, extensions, ['gone_tool']);
  expect(offered(registry)).toEqual(['read', 'bash', 'stage', 'web_search', 'tool_search']);
});

it('lists every tool the model calls with whether Visor needs it', () => {
  const helper = defineExtension({
    name: 'helper',
    tools: [{ ...tool('pi.codemode.models.classify'), callers: ['tools'] as const }],
  });

  expect(toolCatalog([helper])).toEqual([]);
  expect(toolCatalog(extensions)).toContainEqual({
    name: 'stage',
    description: 'The stage tool. More detail.',
    required: true,
    deferred: false,
    tokens: expect.any(Number),
  });
  expect(toolCatalog(extensions).filter((item) => item.required)).toHaveLength(2);
});

it('neither lists nothing_to_add in Settings nor lets Settings turn it off', () => {
  const visorOwn = [...extensions, defineExtension({ name: 'linked', tools: [nothingToAddTool] })];

  const registry = createRegistry();

  installExtensions(registry, visorOwn, [TOOL_NAMES.nothing_to_add, 'bash']);

  expect(offered(registry)).toContain(TOOL_NAMES.nothing_to_add);
  expect(offered(registry)).not.toContain('bash');
  expect(toolCatalog(visorOwn).map(({ name }) => name)).not.toContain(TOOL_NAMES.nothing_to_add);
});

const ONLY_IN_VMS = new Set<string>([TOOL_NAMES.pull_request, TOOL_NAMES.jira_ticket]);

it('keeps the registered model tools and deferred flags aligned with the shared catalog, code mode first in Settings', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-tool-catalog-'));

  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_DATABASE: join(directory, 'pi.sqlite'), JIRA_WORKSPACE: directory }),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  try {
    const { tools } = await app.setup.capabilities();

    expect(tools.map(({ name }) => name).sort()).toEqual(
      Object.keys(TOOL_CATALOG)
        .filter((name) => !offeredByVisor(name) && !ONLY_IN_VMS.has(name))
        .sort(),
    );

    for (const tool of tools) {
      expect(tool.deferred, tool.name).toBe(toolInfo(tool.name)?.deferred ?? false);
    }

    expect(tools[0]?.name).toBe(TOOL_NAMES.codemode);
    expect(tools.at(-1)?.name).toBe(TOOL_NAMES.tool_search);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
