import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import {
  defaultHeartbeat,
  type HeartbeatSettings,
  type HeartbeatView,
} from '@visor/shared/heartbeat';
import { eventually } from '@visor/testing/eventually.fixture';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import type { DiscordGateway } from '~/server/discord/gateway';
import type { GhCommand } from '~/server/github/commands';
import { HeartbeatDoc, parseHeartbeatInput } from '~/server/heartbeat/documents';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createTaskClock } from '~/server/runtime/task-clock.fixture';
import { BoardDoc, requireItem } from '~/server/workflow/documents';

const OWNER = '100000000000000001';
const TOKEN = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(27)}`;
const HOME = 'http://home.test';
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// Discord that records what's sent, and a home whose calendar has a meeting in ten minutes.
const fakes = () => {
  const sent: { channel: string; text: string }[] = [];
  const discord = { down: false };

  const gateway: DiscordGateway = {
    start: async () => 'Visor#0001',
    send: async (channel, text) => {
      if (discord.down) throw new Error('Discord is down.');

      sent.push({ channel, text });
    },
    sendVoice: async () => {},
    typing: async () => {},
    react: async () => {},
    openThread: async () => 'thread-1',
    isDm: async (channel) => channel.startsWith('dm-'),
    openDm: async (user) => `dm-${user}`,
    close: async () => {},
  };

  const meeting = new Date(Date.now() + 10 * 60_000).toISOString();

  const home = (async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;

    if (path === '/api/calendars')
      return Response.json([{ entity_id: 'calendar.work', name: 'Work' }]);

    if (path === '/api/calendars/calendar.work')
      return Response.json([{ summary: 'Standup', start: { dateTime: meeting } }]);

    return Response.json({ location_name: 'Home' });
  }) as typeof fetch;

  return { sent, discord, gateway, home };
};

const openHeartbeatApp = async (reply: string, gh?: GhCommand) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-heartbeat-'));
  const { options, faux } = createFixtureModels();
  const { sent, discord, gateway, home } = fakes();
  const clock = createTaskClock();

  faux.setResponses(Array.from({ length: 10 }, () => fauxAssistantMessage(reply)));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
    secrets: createMemorySecretRows({
      discord: { token: TOKEN, allowedUsers: [OWNER] },
      'home-assistant': { url: HOME, token: 'h'.repeat(24) },
    }),
    discordGateway: () => gateway,
    homeAssistantFetch: home,
    now: clock.now,
    ...(gh ? { integrationCommands: { gh } } : {}),
  });

  const stopClock = clock.start(app.harness);

  cleanup.push(async () => {
    stopClock();
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  await eventually(async () => (await app.dashboard()).discord?.connected);

  return { app, sent, discord };
};

// All day in UTC, so the first check runs as soon as it's switched on.
const allDay: HeartbeatSettings = {
  ...defaultHeartbeat('UTC'),
  enabled: true,
  windows: [{ start: '00:00', end: '23:59' }],
  sources: ['calendar'],
};

const waitForBeat = (read: () => Promise<HeartbeatView>, count = 1) =>
  eventually(
    async () => {
      const view = await read();

      return view.beats.length >= count ? view : undefined;
    },
    { message: 'Timed out waiting for the heartbeat.' },
  );

test('a meeting about to start reaches Discord, in the day’s heartbeat chat', async () => {
  const { app, sent } = await openHeartbeatApp('Standup in 10 minutes.');

  await app.heartbeat.save(allDay);

  const view = await waitForBeat(() => app.heartbeat.view());
  const [beat] = view.beats;

  expect(beat?.outcome).toBe('sent');
  expect(beat?.noticed?.[0]).toMatch(/^"Standup" starts in \d+ min$/);
  expect(sent).toEqual([{ channel: `dm-${OWNER}`, text: 'Standup in 10 minutes.' }]);
  expect(view.today).toBe(beat?.chat);
  expect(view.nextAt).toBeDefined();

  const chat = (await app.dashboard()).chats?.find((item) => item.key === view.today);

  expect(chat?.summary).toMatch(/^Heartbeat, /);
});

test('the model can stay quiet, and the same news is never news twice', async () => {
  const { app, sent } = await openHeartbeatApp('QUIET');

  await app.heartbeat.save(allDay);
  expect((await waitForBeat(() => app.heartbeat.view())).beats[0]?.outcome).toBe('quiet');

  await app.heartbeat.check();

  const view = await waitForBeat(() => app.heartbeat.view(), 2);

  expect(view.beats[0]?.outcome).toBe('nothing');
  expect(sent).toEqual([]);
  // Check now took over from the waiting task, and the schedule carries on after it.
  expect(view.revision).toBe(2);
  expect(view.nextAt).toBeDefined();
});

test('news that couldn’t go out is held, and goes out on the next check', async () => {
  const { app, sent, discord } = await openHeartbeatApp('Standup in 10 minutes.');

  discord.down = true;
  await app.heartbeat.save(allDay);
  expect((await waitForBeat(() => app.heartbeat.view())).beats[0]).toMatchObject({
    outcome: 'failed',
    error: 'Discord is down.',
  });

  discord.down = false;
  await app.heartbeat.check();

  expect((await waitForBeat(() => app.heartbeat.view(), 2)).beats[0]?.outcome).toBe('sent');
  expect(sent).toHaveLength(1);
});

test('switched off, it keeps its settings and stops checking', async () => {
  const { app } = await openHeartbeatApp('QUIET');
  const saved = await app.heartbeat.save({ ...allDay, enabled: false });

  expect(saved.settings.enabled).toBe(false);
  expect(saved.nextAt).toBeUndefined();
  expect((await app.heartbeat.view()).revision).toBe(1);
});

test('settings are checked before they are saved', async () => {
  const { app } = await openHeartbeatApp('QUIET');

  expect(() => parseHeartbeatInput({ ...allDay, everyMinutes: 1 })).toThrow(
    'Provide the heartbeat settings',
  );
  await expect(app.heartbeat.check()).rejects.toThrow('Save the heartbeat settings first.');
  expect(() => parseHeartbeatInput({ ...allDay, days: [7] })).toThrow(
    'Provide the heartbeat settings',
  );

  // Only the settings' own fields are kept.
  const saved = await app.heartbeat.save(
    parseHeartbeatInput({ ...allDay, enabled: false, extra: 'x'.repeat(100) }),
  );

  expect(Object.keys(saved.settings)).not.toContain('extra');

  // No hours is allowed and never checks, like switching it off; every day is left out.
  const none = await app.heartbeat.save({ ...allDay, windows: [], days: [0, 1, 2, 3, 4, 5, 6] });

  expect(none.nextAt).toBeUndefined();
  expect(none.settings).not.toHaveProperty('days');
});

const PULL_URL = 'https://github.com/example/site/pull/9';

const pullNode = {
  number: 9,
  title: 'Rename the helper',
  url: PULL_URL,
  isDraft: false,
  updatedAt: '2026-10-20T10:00:00Z',
  headRefName: 'rename',
  baseRefName: 'main',
  additions: 3,
  deletions: 1,
  reviewDecision: 'CHANGES_REQUESTED',
  mergeable: 'MERGEABLE',
  author: { login: 'owner' },
  repository: { nameWithOwner: 'example/site' },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
};

// gh with one open pull request, whose reviewer left a comment the owner hasn't answered.
const reviewedGh: GhCommand = async (args) => {
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';

  if (query.includes('pullRequests(states: OPEN'))
    return JSON.stringify({
      data: { viewer: { login: 'owner', pullRequests: { nodes: [pullNode] } } },
    });

  if (query.includes('search')) return JSON.stringify({ data: { search: { nodes: [] } } });

  if (query.includes('reviewThreads'))
    return JSON.stringify({
      data: {
        viewer: { login: 'owner' },
        repository: {
          pullRequest: {
            ...pullNode,
            body: '',
            reviewThreads: {
              nodes: [
                {
                  path: 'src/helper.ts',
                  line: 3,
                  diffSide: 'RIGHT',
                  isResolved: false,
                  isOutdated: false,
                  comments: {
                    nodes: [
                      {
                        author: { login: 'reviewer' },
                        authorAssociation: 'MEMBER',
                        body: 'Call it formatDate.',
                        createdAt: '2026-10-20T11:00:00Z',
                      },
                    ],
                  },
                },
              ],
            },
            comments: { nodes: [] },
            reviews: { nodes: [] },
            checks: { nodes: [] },
          },
        },
      },
    });

  return JSON.stringify({ data: { viewer: { login: 'owner' } } });
};

test('review feedback goes to the linked chat, which can’t push until the owner replies', async () => {
  const { app } = await openHeartbeatApp('QUIET', reviewedGh);

  const chat = await app.chats.createChat(
    { content: 'Rename the helper.', mode: 'folder' },
    { id: 'owner', username: 'owner', name: 'Owner' },
  );

  await app.conversations.link(chat.key, { pullRequest: { number: 9, url: PULL_URL } });
  await app.heartbeat.save({ ...allDay, sources: ['feedback'] });

  const [beat] = (await waitForBeat(() => app.heartbeat.view())).beats;

  expect(beat?.noticed?.[0]).toContain('Visor is fixing them in');

  const held = (await app.dashboard()).chats?.find((item) => item.key === chat.key);

  const asked = (await app.conversations.snapshot(chat.key)).messages.filter(
    (message) => message.role === 'user',
  );

  expect(held?.pushHold).toMatchObject({ pull: PULL_URL });
  expect(asked.at(-1)?.text).toContain('src/helper.ts:3');
  expect(asked.at(-1)?.text).toContain('reviewer: Call it formatDate.');

  // The same feedback isn't handed over twice.
  await app.heartbeat.check();
  await waitForBeat(() => app.heartbeat.view(), 2);
  expect(
    (await app.conversations.snapshot(chat.key)).messages.filter(
      (message) => message.role === 'user',
    ),
  ).toHaveLength(asked.length);

  await app.conversations.message(chat.key, 'Looks good, push it.', 'followUp', 'owner-reply');
  expect((await app.dashboard()).chats?.find((item) => item.key === chat.key)).not.toHaveProperty(
    'pushHold',
  );
});

// The chat moves while the heartbeat reads its pull request, before the handoff.
const meanwhile = async (change: (app: Application, key: string) => Promise<unknown>) => {
  const moved = { app: undefined as Application | undefined, key: '' };

  const gh: GhCommand = async (args, options) => {
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';

    if (query.includes('reviewThreads') && moved.app) await change(moved.app, moved.key);

    return reviewedGh(args, options);
  };

  const { app } = await openHeartbeatApp('QUIET', gh);

  const chat = await app.chats.createChat(
    { content: 'Rename the helper.', mode: 'folder' },
    { id: 'owner', username: 'owner', name: 'Owner' },
  );

  await app.conversations.link(chat.key, { pullRequest: { number: 9, url: PULL_URL } });

  const before = (await app.conversations.snapshot(chat.key)).messages.filter(
    (message) => message.role === 'user',
  ).length;

  Object.assign(moved, { app, key: chat.key });

  return { app, key: chat.key, before };
};

test('a chat that starts waiting on the owner while its pull request is read hears nothing yet', async () => {
  const { app, key, before } = await meanwhile(async (running, chat) => {
    const id = (await running.harness.snapshot(BoardDoc, running.root.id, BACKGROUND_CONTEXT))
      ?.tickets[chat];

    const found = id && (await running.harness.conversation(id, BACKGROUND_CONTEXT));

    if (!found) throw new Error(`Missing ${chat}.`);

    await found.commit(async (tx) => {
      Object.assign(await requireItem(tx, found.id), {
        status: 'blocked',
        blocker: 'Which name?',
      });
    }, BACKGROUND_CONTEXT);
  });

  await app.heartbeat.save({ ...allDay, sources: ['feedback'] });

  const [beat] = (await waitForBeat(() => app.heartbeat.view())).beats;
  const { ticket, messages } = await app.conversations.snapshot(key);

  expect(beat?.noticed ?? []).toEqual([]);
  expect(ticket).toMatchObject({ status: 'blocked', blocker: 'Which name?' });
  expect(ticket).not.toHaveProperty('pushHold');
  expect(messages.filter((message) => message.role === 'user')).toHaveLength(before);
});

test('switching the heartbeat off while it reads feedback starts no fix', async () => {
  const { app, key, before } = await meanwhile((running) =>
    running.heartbeat.save({ ...allDay, enabled: false, sources: ['feedback'] }),
  );

  await app.heartbeat.save({ ...allDay, sources: ['feedback'] });

  const task = (await app.harness.snapshot(HeartbeatDoc, app.root.id, BACKGROUND_CONTEXT))?.task;

  if (!task) throw new Error('Missing the heartbeat task.');

  // Switched off mid-read, the check carries on to its end, when a fix would have started.
  await app.harness.waitForTask(task, BACKGROUND_CONTEXT);
  expect((await app.heartbeat.view()).settings.enabled).toBe(false);

  const { ticket, messages } = await app.conversations.snapshot(key);

  expect(ticket).not.toHaveProperty('pushHold');
  expect(messages.filter((message) => message.role === 'user')).toHaveLength(before);
});
