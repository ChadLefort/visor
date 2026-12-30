import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createFixtureModels, openFixtureApplication } from './application.fixture';
import type { Config } from './config';
import { loadConfig } from './config.fixture';

type Overrides = Omit<Partial<Parameters<typeof openFixtureApplication>[0]>, 'config'> & {
  config?: Partial<Config>;
};

export const openTemporaryApplication = async ({
  config: settings,
  ...options
}: Overrides = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-application-'));

  const config = {
    ...loadConfig(),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
    ...settings,
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    ...options,
  });

  const close = async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  };

  return { app, config, root, close };
};
