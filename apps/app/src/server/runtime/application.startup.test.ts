import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { AgentDoc, Harness, MemoryStorage } from '@earendil-works/pi-durable';

import { ChatPrunerDoc } from '@/server/chats/prune';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import type { DiscordGateway } from '@/server/discord/gateway';
import { JiraDoc } from '@/server/jira/jira';
import { BoardDoc } from '@/server/workflow/documents';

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

  await rows('discord').write({ token: 'fixture-token', allowedUsers: [] });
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
    typing: async () => {},
    react: async () => {},
    openThread: async () => 'thread',
    isDm: async () => false,
    openDm: async () => 'dm',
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

test('turning Jira off stops the watcher a profile already has, and on starts it again', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-jira-watcher-'));
  let reads = 0;

  // The same profile on disk, opened three times.
  const open = (enabled: boolean) =>
    openFixtureApplication({
      config: {
        ...loadConfig(),
        jiraEnabled: enabled,
        jiraIntervalMs: 15000,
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

  // Off, it has no watcher to read later, and it didn't read as it opened.
  expect(await watcher(off)).toBeUndefined();
  expect(reads).toBe(before);
  await off.close();

  const again = await open(true);

  expect(await watcher(again)).toBeString();
  expect(await watcher(again)).not.toBe(first);
  await again.close();
  await rm(root, { recursive: true, force: true });
});

test("an older profile's Jira watcher and chat pruner move off the board and keep running", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-board-move-'));

  const open = () =>
    openFixtureApplication({
      config: {
        ...loadConfig(),
        jiraEnabled: true,
        jiraIntervalMs: 15000,
        jiraProjects: { PROJ: [root] },
        database: join(root, 'state.sqlite'),
      },
      modelOptions: createFixtureModels().options,
      jiraReader: async () => [],
    });

  type App = Awaited<ReturnType<typeof open>>;

  const read = async (app: App) => ({
    jira: await app.harness.snapshot(JiraDoc, app.root.id, BACKGROUND_CONTEXT),
    pruner: (await app.harness.snapshot(ChatPrunerDoc, app.root.id, BACKGROUND_CONTEXT))?.task,
    board: await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT),
  });

  // Every live watcher and pruner, so a second one started beside the first shows.
  const live = async (app: App) =>
    (await app.harness.inspect(BACKGROUND_CONTEXT)).tasks
      .map(({ record }) => record)
      .filter((record) => ['sdlc.jira-watch', 'durable.chat-prune'].includes(record.kind))
      .map((record) => String(record.id))
      .sort();

  const first = await open();
  const started = await read(first);
  const watcher = started.jira?.task;
  const pruner = started.pruner;

  if (!watcher || !pruner) throw new Error('The profile has no watcher or pruner.');

  const tasks = await live(first);

  expect(tasks).toEqual([watcher, pruner].sort());

  // Back to how older profiles kept them: on the board, with the new documents empty.
  await first.root.commit(async (tx) => {
    const board = await tx.doc(BoardDoc, first.root.id);
    const jira = await tx.doc(JiraDoc, first.root.id);
    const chatPruner = await tx.doc(ChatPrunerDoc, first.root.id);

    board.jira = { baseline: true, seen: ['PROJ-1'], lastPoll: '2026-11-01T00:00:00.000Z' };
    board.watcher = watcher;
    board.pruner = pruner;
    Object.assign(jira, { baseline: false, seen: [] });
    delete jira.task;
    delete jira.lastPoll;
    delete jira.candidates;
    delete chatPruner.task;
  }, BACKGROUND_CONTEXT);
  await first.close();

  for (const _ of ['moved', 'opened again']) {
    const app = await open();
    const { jira, pruner: storedPruner, board } = await read(app);

    expect(jira?.task).toBe(watcher);
    expect(jira?.baseline).toBe(true);
    expect(jira?.seen).toEqual(['PROJ-1']);
    expect(storedPruner).toBe(pruner);
    expect(board?.jira).toBeUndefined();
    expect(board?.watcher).toBeUndefined();
    expect(board?.pruner).toBeUndefined();
    expect(await live(app)).toEqual(tasks);
    await app.close();
  }

  await rm(root, { recursive: true, force: true });
});

test("a copied profile's general chats move to this computer's chats folder", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-relink-'));
  const owner = { id: 'owner', username: 'owner', name: 'Owner' };

  const open = (folder: string) =>
    openFixtureApplication({
      config: {
        ...loadConfig({}),
        jiraProjects: { PROJ: [root] },
        database: join(root, folder, 'state.sqlite'),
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

  // As if this profile came from the Mac.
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
    // Nothing shows the open waiting except time passing, so it gets a moment to go wrong.
    await Bun.sleep(20);
    expect(opened).toBe(false);
    expect(pushStarted).toBe(false);
    expect(resumed).toBe(0);
  } finally {
    release.resolve();

    const app = await opening;

    expect(resumed).toBe(1);
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
