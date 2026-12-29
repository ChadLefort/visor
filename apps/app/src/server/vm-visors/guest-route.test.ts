import { afterEach, expect, it, mock } from 'bun:test';

import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { makeRepo, removeRepos, writeIn } from '~/server/git/repo.fixture';
import { createAsks } from '~/server/vm-runs/asks';

import {
  createGuestRoutes,
  GUEST_CHATS_PATH,
  GUEST_MESSAGES_PATH,
  GUEST_PROJECT_FILES_PATH,
  GUEST_RUNS_PATH,
  GUEST_TICKETS_PATH,
  GUEST_UNSAVED_PATH,
} from './guest-route';
import type { ForHost } from './guest-route';

const KEY = 'chat-00000000-0000-4000-8000-000000000001';
const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };

const fixture = () => {
  const startChat = mock<ForHost['startChat']>(async () => generalTicket);
  const admitTicket = mock<ForHost['admitTicket']>(async () => generalTicket);

  const takeProjectFiles = mock<ForHost['takeProjectFiles']>(async () => ({
    kept: [{ path: '.env' }],
  }));

  const start = mock<ForHost['runs']['start']>(async () => generalTicket);
  const send = mock<ForHost['runs']['send']>(async () => undefined);
  const carryOn = mock<ForHost['carryOn']>(async () => ({ key: KEY, summary: 'Mail' }));

  const api = new Hono<ApiEnv>()
    .use(async (c, next) => {
      c.set('session', { owner: OWNER } as never);
      await next();
    })
    .route(
      '/api',
      createGuestRoutes({
        peerRuns: {
          runFor: () => Promise.reject(new Error('No run starts here.')),
          execFor: () => Promise.reject(new Error('No command runs here.')),
          bundleFor: () => Promise.reject(new Error('No run is here.')),
        },
        asks: createAsks(),
        places: { keep: async () => undefined },
        reportFor: () => Promise.reject(new Error('No report comes here.')),
        startChat,
        admitTicket,
        takeProjectFiles,
        carryOn,
        runs: { start, send },
        modelCalls: {
          waiting: () => [],
          read: () => '{}',
          answer: async () => undefined,
          watch: () => () => undefined,
        },
        keepModels: async () => undefined,
        keepSubagents: async () => undefined,
        keepCouncils: async () => undefined,
        memory: { keep: async () => undefined, watch: () => () => undefined },
      }),
    );

  const post = (path: string, body: unknown, method = 'POST') =>
    api.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  return { startChat, admitTicket, takeProjectFiles, carryOn, start, send, post };
};

afterEach(removeRepos);

it('says what would be lost with the VM', async () => {
  const { post } = fixture();
  const { path: folder } = await makeRepo();

  await writeIn(folder, 'notes.md', '1');

  expect(await (await post(GUEST_UNSAVED_PATH, { folder, directories: [] })).json()).toEqual([
    { path: folder, main: true, changed: 1, loose: false },
  ]);
});

const chat = { content: 'Summarize the mail.', mode: 'folder', folder: '/work/shop' };
const run = { title: 'Mail', description: 'Two new mails.', archives: true, reportOnly: true };

it('starts a cron’s run as one, and any other chat as the chat it is', async () => {
  const { startChat, start, post } = fixture();

  expect((await post(GUEST_CHATS_PATH, { key: KEY, chat, origin: 'cron', run })).status).toBe(201);
  expect(start).toHaveBeenCalledWith(
    expect.objectContaining({ chat: KEY, project: '/work/shop', ...run }),
    OWNER,
  );
  expect(startChat).not.toHaveBeenCalled();

  expect((await post(GUEST_CHATS_PATH, { key: KEY, chat })).status).toBe(201);
  expect(startChat).toHaveBeenCalledTimes(1);
  expect(start).toHaveBeenCalledTimes(1);
});

it('passes a cron’s next run on to its chat', async () => {
  const { send, post } = fixture();

  const next = {
    chat: KEY,
    id: 'cron:1',
    description: 'Again.',
    asides: [],
    archives: false,
    reportOnly: true,
  };

  expect((await post(GUEST_RUNS_PATH, next)).status).toBe(200);
  expect(send).toHaveBeenCalledWith(next);
});

it('gives a chat its limits and the owner’s message by its age, also when it carries on', async () => {
  const { startChat, carryOn, post } = fixture();
  const word = { id: 'owner-1', age: 60_000 };
  const limits = { guarded: true, sandboxed: true } as const;
  const before = Date.now();

  expect(
    (await post(GUEST_CHATS_PATH, { key: KEY, chat, origin: 'agent', word, limits })).status,
  ).toBe(201);

  const [input, , origin, given, key] = startChat.mock.calls[0] ?? [];
  const said = typeof input?.said === 'object' ? input.said : undefined;

  expect({ origin, given, key, id: said?.id }).toEqual({
    origin: 'agent',
    given: limits,
    key: KEY,
    id: 'owner-1',
  });
  expect(said?.at).toBeGreaterThanOrEqual(before - word.age);
  expect(said?.at).toBeLessThanOrEqual(Date.now() - word.age);

  const message = { key: KEY, content: 'And the views?', requestId: 'linked-continue:1', word };

  expect((await post(GUEST_MESSAGES_PATH, message)).status).toBe(200);
  expect(carryOn).toHaveBeenCalledWith(message);
  expect((await post(GUEST_MESSAGES_PATH, { ...message, key: '../other' })).ok).toBe(false);
  expect(carryOn).toHaveBeenCalledTimes(1);
});

it('starts a ticket for the owner, and never one under a chat’s key or without its mode', async () => {
  const { admitTicket, post } = fixture();

  const ticket = {
    key: 'PROJ-1',
    project: '/work/shop',
    summary: 'Fix the cart',
    description: 'It forgets.',
    mode: 'manual',
  };

  expect((await post(GUEST_TICKETS_PATH, ticket)).status).toBe(201);
  expect(admitTicket).toHaveBeenCalledWith(ticket, OWNER);

  for (const change of [
    { key: KEY },
    { key: '../PROJ-1' },
    { project: 'shop' },
    { mode: undefined },
  ]) {
    expect((await post(GUEST_TICKETS_PATH, { ...ticket, ...change })).ok).toBe(false);
  }

  expect(admitTicket).toHaveBeenCalledTimes(1);
});

it('takes project files by paths inside the project, and says which it left alone', async () => {
  const { takeProjectFiles, post } = fixture();

  const give = (path: string, contents = 'QT0x') =>
    post(GUEST_PROJECT_FILES_PATH, { project: '/work/shop', files: [{ path, contents }] }, 'PUT');

  expect(await (await give('apps/api/.env')).json()).toEqual({ kept: [{ path: '.env' }] });
  expect(takeProjectFiles).toHaveBeenCalledTimes(1);

  for (const path of [
    '/etc/passwd',
    '../.env',
    'a/../../b',
    'a//b',
    './a',
    String.raw`a\b`,
    'a\0b',
    '',
    '.git/hooks/pre-push',
    'vendor/.GIT/config',
  ]) {
    expect((await give(path)).ok).toBe(false);
  }

  expect((await give('.env', 'not base64!')).ok).toBe(false);
  expect(takeProjectFiles).toHaveBeenCalledTimes(1);
});
