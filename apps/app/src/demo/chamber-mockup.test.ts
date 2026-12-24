import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { setGitIdentity } from '~/server/git/repo.fixture';
import type { Application } from '~/server/runtime/application';
import { openFixtureApplication, settleChat } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createDemoModels } from './models';
import { seedPlanning } from './planning';
import { createDemoResponder, demoScenarios } from './script';
import { createDemoRepository, shareChamberMockup } from './workspace';

setGitIdentity();

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openDemo = async (): Promise<{ app: Application; repository: string }> => {
  const root = await mkdtemp(join(tmpdir(), 'demo-chamber-mockup-'));
  const repository = join(root, 'test-chambers');

  await createDemoRepository(repository);

  const scenarios = demoScenarios('http://127.0.0.1:9');

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { TEST: [repository] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: createDemoModels(createDemoResponder(scenarios, repository), Infinity),
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const chambers = scenarios.find(({ key }) => key === 'TEST-436');

  if (!chambers) throw new Error('The demo has no TEST-436.');

  const { key, summary, description } = chambers;

  await app.jira.createTicket({ key, summary, description });

  return { app, repository };
};

it("answers the owner's mockup after TEST-436's research, in the stage the ticket is in", async () => {
  const { app, repository } = await openDemo();

  await settleChat(app, 'TEST-436');

  const paused = (await app.conversations.snapshot('TEST-436')).ticket;

  expect([paused.stage, paused.status]).toEqual(['branch', 'approval']);

  // The rest of the seed comes between, like the todo that links TEST-436 and so changes what its
  // agent is told about its schedule.
  await seedPlanning(app, repository, Date.now());
  await shareChamberMockup(app.conversations);
  await settleChat(app, 'TEST-436');

  const { messages, ticket } = await app.conversations.snapshot('TEST-436');

  expect(messages.filter((message) => message.role === 'tool' && message.error)).toEqual([]);
  expect(messages.at(-1)).toMatchObject({ role: 'assistant' });
  expect(messages.at(-1)?.text).toStartWith('Got the mockup.');
  expect([ticket.stage, ticket.status]).toEqual(['branch', 'approval']);
}, 20_000);
