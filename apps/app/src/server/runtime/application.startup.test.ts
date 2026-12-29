import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { AgentDoc, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { createDevices } from '~/server/devices/service';
import type { DiscordGateway } from '~/server/discord/gateway';
import { JiraDoc } from '~/server/jira/jira';
import { createTerminals } from '~/server/terminals/sessions';
import { BoardDoc } from '~/server/workflow/documents';

import { createFixtureModels, openFixtureApplication } from './application.fixture';
import { loadConfig } from './config.fixture';

afterEach(() => mock.restore());

test('local readiness and task recovery do not wait for Discord login', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-discord-startup-'));
  const entered = Promise.withResolvers<void>();
  const login = Promise.withResolvers<string>();
  const rows = createMemorySecretRows();
  let linked = false;
  let resumed = false;
  const openHarness = Harness.open;

  await rows('discord').write({ token: 'fixture-token' });
  spyOn(Harness, 'open').mockImplementation(async (...args) => {
    const harness = await openHarness(...args);
    const resume = harness.resume.bind(harness);

    spyOn(harness, 'resume').mockImplementation(() => {
      resumed = true;
      resume();
    });

    return harness;
  });

  const gateway: DiscordGateway = {
    start: () => {
      expect(linked).toBe(true);
      entered.resolve();

      return login.promise;
    },
    close: async () => {},
    send: async () => {},
    sendVoice: async () => {},
    reply: async () => {},
    typing: async () => {},
    react: async () => {},
    openThread: async () => 'thread',
    isDm: async () => false,
    openDm: async () => 'dm',
    owner: async () => undefined,
  };

  const opening = openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    discordGateway: () => gateway,
    secrets: (name) => ({
      ...rows(name),
      read: async () => {
        if (name === 'link') linked = true;

        return rows(name).read();
      },
    }),
  });

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await entered.promise;

    const app = await Promise.race([
      opening,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Startup waited for Discord login')), 1000);
      }),
    ]);

    expect(resumed).toBe(true);
    expect(await app.dashboard()).toBeDefined();
  } finally {
    clearTimeout(timer);
    login.resolve('Fixture bot');
    await (await opening).close();
    await rm(root, { recursive: true, force: true });
  }
});

const openedHarness = () => {
  const openHarness = Harness.open;
  const closed: string[] = [];

  spyOn(Harness, 'open').mockImplementation(async (...args) => {
    const harness = await openHarness(...args);
    const close = harness.close.bind(harness);

    harness.close = async (context) => {
      closed.push('harness');

      return close(context);
    };

    return harness;
  });

  return closed;
};

test.each([
  ['a connector', 'discord', []],
  ['a part built on the runtime', 'browser-extension', []],
  ['the last assembly', 'git-avatars', ['terminals']],
])('startup that fails at %s closes what was already open', async (_, failing, parts) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-failed-startup-'));
  const rows = createMemorySecretRows();
  const closed = openedHarness();
  const terminals = createTerminals();

  try {
    await expect(
      openFixtureApplication({
        config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
        storage: new MemoryStorage(),
        modelOptions: createFixtureModels().options,
        terminals: {
          ...terminals,
          closeAll: () => {
            closed.push('terminals');

            return terminals.closeAll();
          },
        },
        secrets: (name) => {
          if (name === failing) throw new Error(`No ${name}.`);

          return rows(name);
        },
      }),
    ).rejects.toThrow(`No ${failing}.`);
    expect(closed).toEqual([...parts, 'harness']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('turning Jira off stops the watcher a profile already has, and on starts it again', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-jira-watcher-'));
  let reads = 0;

  const open = (enabled: boolean) =>
    openFixtureApplication({
      config: {
        ...loadConfig(),
        jiraEnabled: enabled,
        jiraIntervalMs: 15_000,
        jiraProjects: { PROJ: [root] },
        database: join(root, 'state.sqlite'),
      },
      modelOptions: createFixtureModels().options,
      jiraReader: async () => {
        reads++;

        return [];
      },
    });

  const watcher = async (app: Awaited<ReturnType<typeof open>>) =>
    (await app.harness.snapshot(JiraDoc, app.root.id, BACKGROUND_CONTEXT))?.task;

  const on = await open(true);
  const first = await watcher(on);

  expect(first).toBeString();
  await on.close();

  const before = reads;
  const off = await open(false);

  expect(await watcher(off)).toBeUndefined();
  expect(reads).toBe(before);
  await off.close();

  const again = await open(true);

  expect(await watcher(again)).toBeString();
  expect(await watcher(again)).not.toBe(first);
  await again.close();
  await rm(root, { recursive: true, force: true });
});

test("a copied profile's general chats move to this computer's chats directory", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-relink-'));
  const owner = { id: 'owner', username: 'owner', name: 'Owner' };

  const open = (directory: string) =>
    openFixtureApplication({
      config: {
        ...loadConfig({}),
        jiraProjects: { PROJ: [root] },
        database: join(root, directory, 'state.sqlite'),
      },
      modelOptions: createFixtureModels().options,
    });

  await mkdir(join(root, 'mac'));

  const first = await open('mac');
  const chat = await first.chats.createChat({ content: 'Hello.', mode: 'folder' }, owner);

  const id = (await first.harness.snapshot(BoardDoc, first.root.id, BACKGROUND_CONTEXT))?.tickets[
    chat.key
  ];

  if (!id) throw new Error('Missing the chat.');

  await (await first.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);
  expect((await first.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT))?.cwd).toBe(
    join(root, 'mac', 'chats'),
  );
  await first.close();

  await cp(join(root, 'mac'), join(root, 'tower'), { recursive: true });

  const copied = await open('tower');

  expect((await copied.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT))?.cwd).toBe(
    join(root, 'tower', 'chats'),
  );
  await copied.close();
  await rm(root, { recursive: true, force: true });
});

test('application readiness waits for linked instances before starting dependent services', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-readiness-'));
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const rows = createMemorySecretRows();
  let opened = false;
  let pushStarted = false;
  const openHarness = Harness.open;
  let resumed = 0;

  spyOn(Harness, 'open').mockImplementation(async (...args) => {
    const harness = await openHarness(...args);
    const resume = harness.resume.bind(harness);

    spyOn(harness, 'resume').mockImplementation(() => {
      resumed++;
      resume();
    });

    return harness;
  });

  const opening = openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    secrets: (name) => ({
      ...rows(name),
      read: async () => {
        if (name === 'link') {
          entered.resolve();
          await release.promise;
        }

        if (name === 'push') pushStarted = true;

        return rows(name).read();
      },
    }),
  }).then((app) => {
    opened = true;

    return app;
  });

  try {
    await entered.promise;
    // oxlint-disable-next-line visor/test-sleeps -- Nothing shows the open waiting except time passing, so it gets a moment to go wrong.
    await Bun.sleep(20);
    expect(opened).toBe(false);
    expect(pushStarted).toBe(false);
    expect(resumed).toBe(0);
  } finally {
    release.resolve();

    const app = await opening;

    await eventually(() => resumed === 1);
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('a service that fails to close leaves nothing else open', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-closing-'));
  const terminals = createTerminals();
  const devices = createDevices();

  const closeDevices = spyOn(devices, 'close').mockImplementation(() => {
    throw new Error('The devices did not close.');
  });

  const closeTerminals = spyOn(terminals, 'closeAll').mockImplementation(() => {
    throw new Error('The terminals did not close.');
  });

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    terminals,
    devices,
  });

  const closeSites = spyOn(app.sites, 'close');

  await app.close();

  expect(closeDevices).toHaveBeenCalledTimes(1);
  expect(closeTerminals).toHaveBeenCalledTimes(1);
  expect(closeSites).toHaveBeenCalledTimes(1);
  expect(await app.harness.closed).toEqual({ kind: 'closed' });
  await rm(root, { recursive: true, force: true });
});
