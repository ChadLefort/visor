import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';

import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc } from '~/server/workflow/documents';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-usage-history-'));

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return app;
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
