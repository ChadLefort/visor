import { expect, it } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { KEYED_PATHS } from './keyed-paths';
import { createKeyedRoutes } from './keyed-routes';

it('forwards a key over the LAN to exactly the routes that take one', async () => {
  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_PROVIDER: 'fixture', VISOR_MODEL: 'fixture' }),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  try {
    const keyed = createKeyedRoutes(app, () => ({ streams: new Set() })).routes.filter(
      ({ method }) => method !== 'ALL',
    );

    // MCP clients post their bearer token to a route of its own, ahead of the API's Host gate.
    expect(
      new Map([
        ...keyed.map(({ method, path }) => [path, method] as const),
        [AGENT_MCP_PATH, 'POST'] as const,
      ]),
    ).toEqual(KEYED_PATHS);
  } finally {
    await app.close();
  }
});
