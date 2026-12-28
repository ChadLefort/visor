import { afterEach, expect, it } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { savedLinks } from '~/server/link/link-state.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { closeAgentMcp, connect, serve } from '../agent-mcp.fixture';
import { createMcpRoute } from '../route';

const TOWER = 'https://visor-tower.example.test';
const MAC = 'https://127.0.0.1:1';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  await closeAgentMcp();

  for (const close of cleanups.splice(0)) await close();
});

const start = async () => {
  const config = loadConfig({ PUBLIC_ORIGIN: TOWER });

  const links = savedLinks([
    { url: TOWER, name: 'Tower' },
    { url: MAC, name: 'Mac' },
  ]);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    secrets: createMemorySecretRows({ link: links.row(TOWER) }),
  });

  cleanups.push(() => app.close());

  const { token } = await app.mcpTokens.clients.create({ name: 'Codex', tier: 'automation' });
  const route = createMcpRoute(app.agentMcp, { origin: TOWER, tokens: app.mcpTokens });

  return connect(serve({ route }), token);
};

const ActionSchema = z.object({ enum: z.array(z.string()) });
const GuideSchema = z.object({ contents: z.tuple([z.object({ text: z.string() })]) });

const namesIn = (guide: string) =>
  [...guide.matchAll(/`([a-z][a-z_]*)`/gi)].flatMap(([, name]) => (name ? [name] : []));

it('names only tools, actions and arguments that the client really has in its guides', async () => {
  const client = await start();
  const { tools } = await client.listTools();
  const { resources } = await client.listResources();

  expect(resources.length).toBeGreaterThan(0);

  for (const { uri } of resources) {
    const [{ text }] = GuideSchema.parse(await client.readResource({ uri })).contents;
    const names = namesIn(text);

    const offered = tools
      .filter(({ name }) => names.includes(name))
      .flatMap(({ name, inputSchema: { properties = {} } }) => [
        name,
        ...Object.keys(properties),
        ...(ActionSchema.safeParse(properties.action).data?.enum ?? []),
      ]);

    const known = new Set(offered);

    expect({ uri, unknown: names.filter((name) => !known.has(name)) }).toEqual({
      uri,
      unknown: [],
    });
  }
});
