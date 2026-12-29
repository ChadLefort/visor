import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const testConfig = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-integrations-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  return {
    ...loadConfig(),
    database: join(root, 'state.sqlite'),
    agentsRoot: join(root, 'agents'),
  };
};

test.each([false, true])(
  'integration fixtures override native tool availability: %s',
  async (fixture) => {
    const gh = mock(async () => '{}');
    const deploy = mock(async () => {});
    const jiraReader = mock(async () => []);

    const app = await openFixtureApplication({
      config: await testConfig(),
      storage: new MemoryStorage(),
      modelOptions: createFixtureModels().options,
      jiraReader,
      ...(fixture ? { integrationCommands: { gh, deploy } } : {}),
    });

    cleanups.push(() => app.close());

    const which = Bun.which;

    spyOn(Bun, 'which').mockImplementation((command, options) =>
      command === 'gh' ? null : which(command, options),
    );
    expect(await app.installedTools()).toMatchObject({
      gh: fixture,
      cli: fixture ? ['deploy'] : [],
    });
    expect(app.jira.readAssignedJiraTickets).toBe(jiraReader);
    expect(() => app.panels.jira()).toThrow('Set JIRA_API_TOKEN to use the Jira view.');
    expect(gh).not.toHaveBeenCalled();
    expect(deploy).not.toHaveBeenCalled();
  },
);

test('a Jira token that comes while Visor runs turns the Jira view on, and one that goes turns it off', async () => {
  let ready = false;
  let found = false;

  const offline = async (): Promise<never> => {
    throw new Error('Nothing answers in this test.');
  };

  const app = await openFixtureApplication({
    config: await testConfig(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    integrationCommands: {
      jiraRest: { request: offline, site: offline, avatar: offline, attachment: offline },
      jiraReady: () => ready,
    },
    setup: {
      refreshEnvironment: async () => {
        ready = found;

        return 0;
      },
    },
  });

  cleanups.push(() => app.close());

  const shown = async () => (await app.dashboard()).jira.panel;

  const assigned = async () =>
    app.jira.readAssignedJiraTickets(AbortSignal.timeout(5000), await app.jira.readJiraBoard());

  expect(await shown()).toBe(false);
  await expect(assigned()).rejects.toMatchObject({ kind: 'token' });
  expect(() => app.panels.jira()).toThrow('Set JIRA_API_TOKEN to use the Jira view.');

  const changed = mock(() => {});

  const stop = app.watchCommits(changed);

  cleanups.push(async () => stop());
  found = true;
  changed.mockClear();
  await app.setup.refresh();
  expect(changed).toHaveBeenCalled();
  expect(await shown()).toBe(true);
  await expect(app.panels.jira().board()).rejects.toThrow('Jira read failed.');
  await expect(assigned()).rejects.toMatchObject({ kind: 'rest' });

  found = false;
  await app.setup.refresh();
  expect(await shown()).toBe(false);
});

test.each([
  [['workspaces', 'vm-copies'], true, true],
  [['workspaces', 'vm-copies'], false, false],
  [['workspaces'], true, false],
] as const)(
  'VMs show only when the CLI offers them and devvm is installed (%j, %p)',
  async (offered, installed, shown) => {
    const app = await openFixtureApplication({
      config: await testConfig(),
      storage: new MemoryStorage(),
      modelOptions: createFixtureModels().options,
      cliCapabilities: async () => ({
        status: 'ready',
        cli: { id: 'outside', version: '0.3.0' },
        capabilities: [...offered],
        others: [],
      }),
    });

    cleanups.push(() => app.close());

    const which = Bun.which;

    spyOn(Bun, 'which').mockImplementation((command, options) =>
      command === 'devvm' ? (installed ? '/fixture/devvm' : null) : which(command, options),
    );

    expect((await app.installedTools()).vm).toBe(shown);
  },
);

test.each([
  [
    {
      status: 'ready',
      cli: { id: 'outside', version: '0.3.0' },
      capabilities: ['workspaces', 'deploy'],
    },
    true,
  ],
  [
    { status: 'ready', cli: { id: 'default', version: '0.3.0' }, capabilities: ['workspaces'] },
    false,
  ],
  [{ status: 'unsupported', version: 2 }, false],
  [{ status: 'missing' }, false],
] as const)('deploys show only when the CLI offers them (%j)', async (capabilities, deploys) => {
  const app = await openFixtureApplication({
    config: await testConfig(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    cliCapabilities: async () =>
      capabilities.status === 'ready'
        ? { ...capabilities, capabilities: [...capabilities.capabilities], others: [] }
        : capabilities,
  });

  cleanups.push(() => app.close());

  const tools = await app.installedTools();

  expect(tools.cli.includes('deploy')).toBe(deploys);
  expect(tools.visor).toMatchObject({
    inUse: { source: 'checkout' },
    capabilities: { status: capabilities.status },
  });
});
