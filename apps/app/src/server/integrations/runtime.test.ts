import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';

import { JIRA_NOT_CONNECTED, JiraDoc } from '~/server/jira/jira';
import { JIRA_LOGIN } from '~/server/jira/login.fixture';
import type { JiraRest } from '~/server/jira/panel';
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
    expect(() => app.panels.jira()).toThrow(JIRA_NOT_CONNECTED);
    expect(gh).not.toHaveBeenCalled();
    expect(deploy).not.toHaveBeenCalled();
  },
);

test('connecting Jira turns its view on for everyone watching, and disconnecting turns it off', async () => {
  const rest: JiraRest = {
    request: async (path) => {
      if (path === '/myself') return { accountId: 'me', displayName: 'Chell' };

      throw new Error('Nothing else answers in this test.');
    },
    site: JIRA_LOGIN.url,
    avatar: () => Promise.reject(new Error('No pictures here.')),
    attachment: () => Promise.reject(new Error('No files here.')),
  };

  const app = await openFixtureApplication({
    config: await testConfig(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    integrationCommands: { jiraRest: () => rest },
  });

  cleanups.push(() => app.close());

  const shown = async () => (await app.dashboard()).jira.panel;

  const assigned = async () =>
    app.jira.readAssignedJiraTickets(AbortSignal.timeout(5000), await app.jira.readJiraBoard());

  expect(await shown()).toBe(false);
  await expect(assigned()).rejects.toMatchObject({ kind: 'token' });
  expect(() => app.panels.jira()).toThrow(JIRA_NOT_CONNECTED);

  const changed = mock(() => {});

  const stop = app.watchCommits(changed);

  cleanups.push(async () => stop());
  changed.mockClear();
  await app.panels.jiraLogins.save(JIRA_LOGIN);
  expect(changed).toHaveBeenCalled();
  expect(await shown()).toBe(true);
  await expect(app.panels.jira().board()).rejects.toThrow('Jira read failed.');
  await expect(assigned()).rejects.toMatchObject({ kind: 'rest' });

  await app.panels.jiraLogins.save({ remove: true });
  expect(await shown()).toBe(false);
});

test('another Jira site starts with no boards or watched tickets from the last one', async () => {
  const connected = { accountId: 'me', displayName: 'Chell' };

  const app = await openFixtureApplication({
    config: await testConfig(),
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    integrationCommands: {
      jiraRest: ({ url }) => ({
        request: async () => connected,
        site: url,
        avatar: () => Promise.reject(new Error('No pictures here.')),
        attachment: () => Promise.reject(new Error('No files here.')),
      }),
    },
  });

  cleanups.push(() => app.close());

  const board = { ...DEFAULT_JIRA_BOARD, id: 7, name: 'Old board' };
  const watch = () => app.harness.snapshot(JiraDoc, app.root.id, app.context.context);

  const fill = async () => {
    const { revision, settings } = await app.settings.snapshot();

    await app.settings.update({ revision, settings: { ...settings, jiraBoard: board } });
    await app.root.commit(async (tx) => {
      Object.assign(await tx.doc(JiraDoc, app.root.id), { baseline: true, seen: ['PROJ-1'] });
    }, app.context.context);
  };

  await app.panels.jiraLogins.save(JIRA_LOGIN);
  await fill();
  await app.panels.jiraLogins.save({ ...JIRA_LOGIN, token: 'rotated' });
  expect((await app.settings.snapshot()).settings.jiraBoard).toEqual(board);
  expect(await watch()).toMatchObject({ baseline: true, seen: ['PROJ-1'] });

  await app.panels.jiraLogins.save({ ...JIRA_LOGIN, email: 'caroline@example.com', token: 'hers' });
  expect((await app.settings.snapshot()).settings.jiraBoard).toEqual(board);
  expect(await watch()).toMatchObject({ baseline: false, seen: [] });

  await app.panels.jiraLogins.save({ ...JIRA_LOGIN, url: 'https://other.atlassian.net' });
  expect((await app.settings.snapshot()).settings.jiraBoard).toEqual(DEFAULT_JIRA_BOARD);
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
