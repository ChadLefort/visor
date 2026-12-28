import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/chats/ticket';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, WorkspaceDoc } from '~/server/workflow/documents';
import { AgentsDoc } from '~/server/workflow/subagents/documents';
import { managedCli } from '~/server/workspaces/managed-cli';

import { createKeptUsageRows } from './kept-rows';
import type { KeptUsageRows } from './kept-rows';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async (keptUsage?: KeptUsageRows) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-usage-history-'));

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    managedCli: () => managedCli(join(root, 'missing-visor')),
    ...(keptUsage ? { keptUsage } : {}),
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return app;
};

const storedRows = async () => {
  const { store, close } = await createAuthFixture();

  cleanup.push(close);

  return createKeptUsageRows(store);
};

const response = (model: string, cost: number) => ({
  ...fauxAssistantMessage('Done.', { timestamp: Date.now() }),
  provider: 'anthropic',
  model,
  usage: {
    input: 100,
    output: 50,
    cacheRead: 850,
    cacheWrite: 0,
    totalTokens: 1000,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
  },
});

const conversationOf = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  if (!id) throw new Error(`No conversation for ${key}.`);

  return id;
};

const spend = (app: Application, id: ConversationId, model: string, cost: number) =>
  app.harness.commit(async (tx) => {
    await tx.appendEntry(id, { kind: 'test.usage', model: [response(model, cost)] });
  }, BACKGROUND_CONTEXT);

const subagentSpend = (app: Application, owner: ConversationId, cost: number) =>
  app.harness.commit(async (tx) => {
    const child = await tx.createConversation({ ownership: { kind: 'ownerless' } });

    await tx.appendEntry(child.id, {
      kind: 'test.usage',
      model: [response('claude-haiku-5-5', cost)],
    });

    const agents = await tx.doc(AgentsDoc, owner);

    agents.retired = [...(agents.retired ?? []), child.id];
  }, BACKGROUND_CONTEXT);

test("counts each chat's spend with its subagents', and keeps a removed chat's", async () => {
  const app = await openApp();
  const fix = await app.chats.createChat({ content: 'Fix the login loop.', mode: 'folder' }, OWNER);
  const notes = await app.chats.createChat({ content: 'Release notes.', mode: 'folder' }, OWNER);

  await settleChat(app, fix.key);
  await settleChat(app, notes.key);

  const fixing = await conversationOf(app, fix.key);

  await spend(app, fixing, 'claude-opus-5-5', 4);
  await subagentSpend(app, fixing, 1);
  await spend(app, await conversationOf(app, notes.key), 'claude-opus-5-5', 2);

  const before = await app.usageHistory.provider('anthropic', '7d');

  expect(before.totals.cost).toBe(7);
  expect(before.models.map(({ modelId, cost }) => [modelId, cost])).toEqual([
    ['claude-opus-5-5', 6],
    ['claude-haiku-5-5', 1],
  ]);
  expect(before.places).toEqual([
    { kind: 'conversation', name: 'Fix the login loop.', key: fix.key, cost: 5 },
    { kind: 'conversation', name: 'Release notes.', key: notes.key, cost: 2 },
  ]);

  await app.chats.remove(fix.key);

  const after = await app.usageHistory.provider('anthropic', '7d');

  expect(after.totals.cost).toBe(7);
  expect(after.places).toEqual(before.places);
  expect((await app.usageHistory.overview('7d')).totals.cost).toBe(7);
});

test('counts a chat once when its removal fails, and all it spent once it goes', async () => {
  const app = await openApp();
  const fix = await app.chats.createChat({ content: 'Fix the login loop.', mode: 'folder' }, OWNER);

  await settleChat(app, fix.key);

  const fixing = await conversationOf(app, fix.key);
  const site = await mkdtemp(join(tmpdir(), 'visor-usage-site-'));

  cleanup.push(() => rm(site, { recursive: true, force: true }));
  Bun.spawnSync(['git', 'init', '-q', site]);

  const spent = async () => (await app.usageHistory.provider('anthropic', '7d')).totals.cost;

  await spend(app, fixing, 'claude-opus-5-5', 4);
  await app.harness.commit(async (tx) => {
    Object.assign(await tx.doc(WorkspaceDoc, fixing), {
      sourceRepo: site,
      workspace: site,
      services: ['web'],
    });
  }, BACKGROUND_CONTEXT);

  await expect(app.chats.remove(fix.key)).rejects.toThrow('Try again to remove it anyway.');
  expect(await spent()).toBe(4);

  await spend(app, fixing, 'claude-opus-5-5', 2);
  await app.chats.remove(fix.key);

  expect(await spent()).toBe(6);
});

test('counts a chat once when two removals of it overlap', async () => {
  const app = await openApp(await storedRows());
  const fix = await app.chats.createChat({ content: 'Fix the login loop.', mode: 'folder' }, OWNER);

  await settleChat(app, fix.key);
  await spend(app, await conversationOf(app, fix.key), 'claude-opus-5-5', 4);

  const saves = [await app.usageHistory.keep(fix.key), await app.usageHistory.keep(fix.key)];

  await Promise.all(saves.map(async (save) => save?.()));
  await app.chats.remove(fix.key);

  expect((await app.usageHistory.provider('anthropic', '7d')).totals.cost).toBe(4);
});

test('counts what a chat spends while it is being removed', async () => {
  const app = await openApp(await storedRows());
  const fix = await app.chats.createChat({ content: 'Fix the login loop.', mode: 'folder' }, OWNER);

  await settleChat(app, fix.key);

  const fixing = await conversationOf(app, fix.key);

  await spend(app, fixing, 'claude-opus-5-5', 4);

  const save = await app.usageHistory.keep(fix.key);

  await spend(app, fixing, 'claude-opus-5-5', 2);
  await save?.();
  await app.chats.remove(fix.key);

  expect((await app.usageHistory.provider('anthropic', '7d')).totals.cost).toBe(6);
});

test("keeps a chat's spend on the next try when the database was busy", async () => {
  const rows = await storedRows();
  let busy = true;

  const app = await openApp({
    ...rows,
    keep: async (...kept) => {
      if (busy) throw new Error('The database is busy.');

      await rows.keep(...kept);
    },
  });

  const fix = await app.chats.createChat({ content: 'Fix the login loop.', mode: 'folder' }, OWNER);

  await settleChat(app, fix.key);
  await spend(app, await conversationOf(app, fix.key), 'claude-opus-5-5', 4);

  const save = await app.usageHistory.keep(fix.key);

  await expect(save?.()).rejects.toThrow();
  busy = false;
  await app.chats.remove(fix.key);

  expect((await app.usageHistory.provider('anthropic', '7d')).totals.cost).toBe(4);
});

test("adds a ticket's spend to what it spent before it was removed and started again", async () => {
  const kept = await storedRows();

  const row = {
    chatKey: 'PROJ-1',
    day: '2026-12-27',
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    title: 'Fix the login loop.',
    project: null,
    cost: 4,
    input: 100,
    output: 50,
    cacheRead: 850,
    cacheWrite: 10,
  };

  await kept.keep([row], '2026-12-01');
  await kept.keep(
    [{ ...row, cost: 2, input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }],
    '2026-12-01',
  );

  expect(await kept.since('2026-12-01')).toEqual([
    { ...row, cost: 6, input: 101, output: 52, cacheRead: 853, cacheWrite: 14 },
  ]);
});

test('counts days in the time zone a linked instance asks for', async () => {
  const app = await openApp();
  const fix = await app.chats.createChat({ content: 'Fix the login loop.', mode: 'folder' }, OWNER);

  await settleChat(app, fix.key);
  await spend(app, await conversationOf(app, fix.key), 'claude-opus-5-5', 4);

  const daysIn = async (timeZone: string) =>
    new Set((await app.usageHistory.own({ range: '7d', timeZone })).own.map(({ day }) => day));

  const east = await daysIn('Pacific/Kiritimati');
  const west = await daysIn('Pacific/Niue');

  expect([east.size, west.size]).toEqual([1, 1]);
  expect(east).not.toEqual(west);
});

test('counts what a VM used once, in its chat, or as other work when it names none', async () => {
  const app = await openApp(await storedRows());

  const used = (cost: number) => ({
    provider: 'anthropic',
    model: 'opus',
    message: response('opus', cost),
  });

  const chat = { key: 'chat-in-vm', summary: 'Fix the build', workspace: '/work/site' } as Ticket;

  await app.usageHistory.countInVm({ ...chat, summary: 'Look at the build' }, used(2));
  await app.usageHistory.countInVm(chat, { ...used(3), model: 'sonnet' });
  await app.usageHistory.countInVm(
    { vm: '/work/site.worktrees/fix', project: '/work/site' },
    used(1),
  );

  const { places, totals } = await app.usageHistory.provider('anthropic', '7d');

  expect(totals.cost).toBe(6);
  expect(places).toEqual([
    { kind: 'project', name: 'site', cost: 6 },
    { kind: 'conversation', name: 'Fix the build', key: 'chat-in-vm', cost: 5 },
    { kind: 'conversation', name: 'Other work in a VM', cost: 1 },
  ]);
});
