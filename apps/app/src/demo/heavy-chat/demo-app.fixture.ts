import { afterEach } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { setGitIdentity } from '~/server/git/repo.fixture';
import { openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createDemoModels } from '../models';
import { createDemoResponder } from '../script';
import type { demoScenarios } from '../script';
import { sealedOverrides } from '../sealed';
import { createDemoRepository } from '../workspace';

setGitIdentity();

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

export const openDemoApp = async ({
  sealed = false,
  scenarios = [],
}: { sealed?: boolean; scenarios?: ReturnType<typeof demoScenarios> } = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'demo-chat-'));

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  const repository = join(root, 'test-chambers');

  await createDemoRepository(repository);

  const database = join(root, 'state.sqlite');
  const { chatShell, confineTo } = sealedOverrides({ root, home: root, database });

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), jiraProjects: { TEST: [repository] }, database },
    ...(sealed ? { chatShell, confineTo } : {}),
    storage: new MemoryStorage(),
    modelOptions: createDemoModels(createDemoResponder(scenarios, repository), Infinity),
  });

  cleanup.push(() => app.close());

  return { app, repository, root };
};
