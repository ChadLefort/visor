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
import { TOOL_CATALOG, toolInfo } from '@visor/shared/tool-catalog';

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
  defineExtension({ name: 'two', tools: [tool('stage_report'), tool('web_search')] }),
  defineExtension({ name: 'three', tools: [tool('tool_search')] }),
];

const offered = (registry: ReturnType<typeof createRegistry>) =>
  registry
    .snapshot()
    .tools()
    .map((item) => item.tool.name);

it('leaves turned-off tools out, keeps required ones and brings them back on save', () => {
  const registry = createRegistry();

  installExtensions(registry, extensions, ['bash', 'web_search', 'stage_report', 'tool_search']);
  expect(offered(registry)).toEqual(['read', 'stage_report', 'tool_search']);

  installExtensions(registry, extensions, []);
  expect(offered(registry)).toEqual(['read', 'bash', 'stage_report', 'web_search', 'tool_search']);
  expect(registry.snapshot().installed()).toHaveLength(3);
});

it('lists every tool the model calls with whether Visor needs it', () => {
  const helper = defineExtension({
    name: 'helper',
    tools: [{ ...tool('pi.codemode.models.classify'), callers: ['tools'] as const }],
  });

  expect(toolCatalog([helper])).toEqual([]);
  expect(toolCatalog(extensions)).toContainEqual({
    name: 'stage_report',
    description: 'The stage_report tool. More detail.',
    required: true,
    deferred: false,
    tokens: expect.any(Number),
  });
  expect(toolCatalog(extensions).filter((item) => item.required)).toHaveLength(2);
});

it('keeps the registered model tools and deferred flags aligned with the shared catalog', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-tool-catalog-'));

  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_DATABASE: join(folder, 'pi.sqlite'), JIRA_WORKSPACE: folder }),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  try {
    const { tools } = await app.setup.capabilities();

    expect(tools.map(({ name }) => name).sort()).toEqual(Object.keys(TOOL_CATALOG).sort());

    for (const tool of tools) {
      expect(tool.deferred, tool.name).toBe(toolInfo(tool.name)?.deferred ?? false);
    }
  } finally {
    await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});
