import { afterAll, afterEach, beforeAll } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createDemoModels } from '../models';
import { createDemoResponder } from '../script';
import { sealedOverrides } from '../sealed';
import { createDemoRepository } from '../workspace';

// oxlint-disable-next-line visor/comments
// Tests have no Git identity of their own; the demo's commit takes one from the environment.
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

const cleanup: (() => Promise<void>)[] = [];

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterAll(() => {
  for (const name of Object.keys(IDENTITY)) delete process.env[name];
});

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

export const openDemoApp = async (sealed = false) => {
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
    modelOptions: createDemoModels(createDemoResponder([]), Infinity),
  });

  cleanup.push(() => app.close());

  return { app, repository, root };
};
