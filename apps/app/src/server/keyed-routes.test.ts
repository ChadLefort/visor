import { expect, it } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { KEYED_PATHS } from './keyed-paths';
import { createKeyedRoutes } from './keyed-routes';

it('forwards a key over the LAN to exactly the routes that take one', async () => {
  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_PROVIDER: 'fixture', VISOR_MODEL: 'fixture' }),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  try {
    const keyed = createKeyedRoutes(app).routes.filter(({ method }) => method !== 'ALL');

    expect(new Map(keyed.map(({ method, path }) => [path, method]))).toEqual(KEYED_PATHS);
  } finally {
    await app.close();
  }
});
