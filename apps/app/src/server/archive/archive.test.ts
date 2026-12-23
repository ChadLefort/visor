import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { priorityItems } from '@visor/shared/needs-you/priority';

import { createDesktopBrowsers } from '~/server/browser/desktop';
import { setPin } from '~/server/pins/pins';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

import { archiveWhenFinished, autoArchive, parseAutoArchive, setArchived } from './archive';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const open = async (
  models = createFixtureModels(),
  options: Pick<ApplicationOptions, 'desktopBrowsers'> = {},
) => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-archive-'));
  const config = { ...loadConfig({}), database: join(directory, 'state.sqlite') };
  let app = await openFixtureApplication({ config, modelOptions: models.options, ...options });

  cleanup.push(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const find = async (key: string) =>
    conversationsOf(await app.dashboard()).find((item) => item.key === key) ??
    (await app.archived({ keys: [key], limit: 1 })).items[0];

  const settle = async (key: string) => {
    await settleChat(app, key);

    const ticket = await find(key);

    if (!ticket?.completion && !ticket?.failure) throw new Error('Conversation did not finish.');

    return ticket;
  };

  const chat = async (content: string) => {
    const created = await app.chats.createChat({ content, mode: 'folder' }, FIXTURE_OWNER);

    return created.key;
  };

  return {
    get app() {
      return app;
    },
    find,
    settle,
    chat,
    restart: async () => {
      await app.close();
      app = await openFixtureApplication({ config, modelOptions: createFixtureModels().options });
    },
    status: async (key: string, status: Ticket['status']) => {
      const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[key];

      if (!id) throw new Error('Missing conversation.');

      await app.root.commit(async (tx) => {
        const doc = await tx.doc(ItemDoc, id);

        if (doc.item) doc.item.status = status;
      }, context);
    },
  };
};

test('an archived chat leaves Needs you, stays archived through a restart, and comes back with one click', async () => {
  const fixture = await open();
  const key = await fixture.chat('Say hello.');

  await fixture.settle(key);
  expect(priorityItems(await fixture.app.dashboard()).waiting.map((item) => item.key)).toEqual([
    key,
  ]);

  const answer = await setArchived(fixture.app.context, { key, archived: true });

  expect(answer).toEqual({ key, archived: true, archivedAt: expect.any(String) });
  expect((await fixture.find(key))?.archivedAt).toBe(answer.archivedAt);
  expect(await fixture.app.dashboard()).toMatchObject({ chats: [], archivedCount: 1 });
  await fixture.restart();
  expect((await fixture.find(key))?.archivedAt).toBeDefined();
  expect(await setArchived(fixture.app.context, { key, archived: false })).toEqual({
    key,
    archived: false,
  });
  expect((await fixture.find(key))?.archivedAt).toBeUndefined();
  await expect(
    setArchived(fixture.app.context, { key: 'chat-gone', archived: true }),
  ).rejects.toThrow('Conversation not found');
});

test('a new answer or a blocker brings an archived chat back', async () => {
  const fixture = await open();
  const key = await fixture.chat('First.');
  const first = await fixture.settle(key);

  await setArchived(fixture.app.context, { key, archived: true });
  await fixture.app.conversations.message(key, 'And again.', 'followUp', 'another-answer');

  expect((await fixture.settle(key)).completion?.id).not.toBe(first.completion?.id);
  expect((await fixture.find(key))?.archivedAt).toBeUndefined();
  await setArchived(fixture.app.context, { key, archived: true });
  await fixture.status(key, 'blocked');
  expect((await fixture.find(key))?.archivedAt).toBeUndefined();
});

test('a reason archives once, waits while the chat needs the owner, and a new reason archives again', async () => {
  const fixture = await open();
  const key = await fixture.chat('Ship it.');
  const reason = 'jira:PROJ-1:Ready to Release';

  await fixture.settle(key);
  await fixture.status(key, 'blocked');
  expect(await autoArchive(fixture.app.context, { items: [{ key, reason }] })).toEqual({
    archived: [],
  });
  await fixture.status(key, 'waiting');
  expect(await autoArchive(fixture.app.context, { items: [{ key, reason }] })).toEqual({
    archived: [key],
  });
  expect((await fixture.find(key))?.archivedAt).toBeDefined();
  await setArchived(fixture.app.context, { key, archived: false });
  expect(await autoArchive(fixture.app.context, { items: [{ key, reason }] })).toEqual({
    archived: [],
  });
  expect(
    await autoArchive(fixture.app.context, {
      items: [
        { key, reason: 'pull:owner/repo#2:merged' },
        { key: 'chat-gone', reason },
      ],
    }),
  ).toEqual({ archived: [key] });
  expect(() => parseAutoArchive({ items: [] })).toThrow('Provide');
});

test("a chat another instance asked for waits while it's blocked, though it's out of Needs you", async () => {
  const fixture = await open();
  const key = await fixture.chat('Ship it.');
  const reason = 'pull:owner/repo#1:merged';

  const id = (await fixture.app.harness.snapshot(BoardDoc, fixture.app.root.id, context))?.tickets[
    key
  ];

  if (!id) throw new Error('Missing conversation.');

  await fixture.settle(key);
  await fixture.app.root.commit(async (tx) => {
    const doc = await tx.doc(ItemDoc, id);

    if (doc.item) {
      doc.item.linkedFrom = {
        instance: { url: 'https://macbook.example.test', name: 'MacBook' },
        chat: { key: 'chat-origin', summary: 'Fix the login bug', path: '/chat/chat-origin' },
      };
    }
  }, context);
  await fixture.status(key, 'blocked');
  expect(priorityItems(await fixture.app.dashboard()).waiting).toEqual([]);
  expect(await autoArchive(fixture.app.context, { items: [{ key, reason }] })).toEqual({
    archived: [],
  });
});

const markRun = (fixture: Awaited<ReturnType<typeof open>>, key: string, follow?: boolean) =>
  archiveWhenFinished(
    { harness: () => fixture.app.harness, root: () => fixture.app.root, context },
    key,
    follow,
  );

test('a cron run archives once it finishes cleanly, but not with a question or an error', async () => {
  const models = createFixtureModels();

  models.faux.setResponses([
    fauxAssistantMessage('All clean.'),
    fauxAssistantMessage(
      [
        fauxToolCall('ask', {
          question: 'Which one?',
          options: [{ label: 'This' }, { label: 'That' }],
        }),
      ],
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage([], { stopReason: 'error', errorMessage: 'Provider down.' }),
  ]);

  const fixture = await open(models);
  const clean = await fixture.chat('Run the cleanup.');

  await markRun(fixture, clean);
  await fixture.settle(clean);
  expect((await fixture.find(clean))?.archivedAt).toBeDefined();

  const asked = await fixture.chat('Ask me.');

  await markRun(fixture, asked);
  expect((await fixture.settle(asked)).failure).toBeUndefined();
  expect((await fixture.find(asked))?.archivedAt).toBeUndefined();

  const failed = await fixture.chat('Fail.');

  await markRun(fixture, failed);
  expect((await fixture.settle(failed)).failure).toBeDefined();
  expect((await fixture.find(failed))?.archivedAt).toBeUndefined();
});

test('a cron run stays out of the archive while its card waits for the owner to start it', async () => {
  const models = createFixtureModels();

  models.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('tool_search', { query: 'start runs' })], {
      stopReason: 'toolUse',
    }),
    fauxAssistantMessage(
      [
        fauxToolCall('run', {
          action: 'start',
          parts: [{ title: 'Notes', brief: 'Sum up the notes.', chat: true }],
        }),
      ],
      { stopReason: 'toolUse' },
    ),
  ]);

  const fixture = await open(models);
  const key = await fixture.chat('Split it.');

  await markRun(fixture, key);
  expect((await fixture.settle(key)).splitProposed).toBe(true);
  expect((await fixture.find(key))?.archivedAt).toBeUndefined();
});

test('a continued cron chat archives again only when its latest run finishes cleanly', async () => {
  const models = createFixtureModels();

  models.faux.setResponses([
    fauxAssistantMessage('All clean.'),
    fauxAssistantMessage('Clean again.'),
    fauxAssistantMessage(
      [
        fauxToolCall('ask', {
          question: 'Which one?',
          options: [{ label: 'This' }, { label: 'That' }],
        }),
      ],
      { stopReason: 'toolUse' },
    ),
  ]);

  const fixture = await open(models);
  const key = await fixture.chat('Run the cleanup.');

  await markRun(fixture, key);

  const first = await fixture.settle(key);

  expect(first.archivedAt).toBeDefined();

  const next = async (requestId: string) => {
    const before = (await fixture.find(key))?.completion?.id;

    await markRun(fixture, key, true);
    expect((await fixture.find(key))?.archivedAt).toBeDefined();
    await fixture.app.conversations.message(key, 'Again.', 'followUp', requestId);

    const ticket = await fixture.settle(key);

    expect(ticket.completion?.id).not.toBe(before);

    return ticket;
  };

  expect((await next('run-clean')).archivedAt).toBeDefined();
  expect((await next('run-question')).archivedAt).toBeUndefined();
});

test('a pinned cron run stays put when it finishes', async () => {
  const fixture = await open();
  const key = await fixture.chat('Run the cleanup.');

  await markRun(fixture, key);
  await setPin(fixture.app.pins, { pin: { kind: 'item', key }, pinned: true });
  await fixture.settle(key);
  expect((await fixture.find(key))?.archivedAt).toBeUndefined();
});

test('a shipped chat waits while its question is unanswered', async () => {
  const models = createFixtureModels();

  models.faux.setResponses([
    fauxAssistantMessage(
      [
        fauxToolCall('ask', {
          question: 'Which one?',
          options: [{ label: 'This' }, { label: 'That' }],
        }),
      ],
      { stopReason: 'toolUse' },
    ),
  ]);

  const fixture = await open(models);
  const key = await fixture.chat('Ask me.');

  await fixture.settle(key);
  expect(
    await autoArchive(fixture.app.context, {
      items: [{ key, reason: 'jira:PROJ-1:Ready to Release' }],
    }),
  ).toEqual({ archived: [] });
});

test('an archived chat stays pinned, says so when opened, and still comes back after a restart', async () => {
  const fixture = await open();
  const key = await fixture.chat('Say hello.');

  await fixture.settle(key);
  await setPin(fixture.app.pins, { pin: { kind: 'item', key }, pinned: true });

  const { archivedAt } = await setArchived(fixture.app.context, { key, archived: true });

  expect(await fixture.app.dashboard()).toMatchObject({
    chats: [],
    archivedCount: 1,
    pins: [{ kind: 'item', key }],
  });
  expect((await fixture.app.conversations.snapshot(key)).ticket.archivedAt).toBe(archivedAt);

  await fixture.restart();
  expect((await fixture.app.dashboard()).archivedCount).toBe(1);
  await fixture.status(key, 'blocked');
  expect(await fixture.app.dashboard()).toMatchObject({ chats: [{ key }], archivedCount: 0 });
  expect((await fixture.app.conversations.snapshot(key)).ticket.archivedAt).toBeUndefined();
});

test('an archived chat with a browser open on the desktop stays on the dashboard, marked archived', async () => {
  const browsing = new Set<string>();
  const desktopBrowsers = createDesktopBrowsers();

  const fixture = await open(createFixtureModels(), {
    desktopBrowsers: {
      ...desktopBrowsers,
      refresh: async () => {},
      get: (owner) =>
        browsing.has(owner)
          ? { id: 'browser-1', url: 'https://example.test/', tabs: [], active: 'browser-1' }
          : undefined,
    },
  });

  const key = await fixture.chat('Say hello.');

  await fixture.settle(key);
  browsing.add(String(await fixture.app.conversations.conversationId(key)));
  await setArchived(fixture.app.context, { key, archived: true });

  for (let read = 0; read < 2; read++) {
    expect(await fixture.app.dashboard()).toMatchObject({
      chats: [{ key, archivedAt: expect.any(String), browser: { id: 'browser-1' } }],
      archivedCount: 1,
    });
  }

  browsing.clear();
  expect(await fixture.app.dashboard()).toMatchObject({ chats: [], archivedCount: 1 });
});
