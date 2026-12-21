import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { Ticket } from '@visor/shared/chats/ticket';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import { priorityItems } from '@visor/shared/needs-you/priority';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { readTicketStates } from '~/server/conversations/tickets';
import {
  clearNotices,
  markCompletionViewed,
  parseCompletionView,
  parseSnooze,
  readCompletionViews,
  readSnoozedTickets,
  snoozeConversation,
} from '~/server/notices/cleared';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import { createTicketRoutes } from '~/server/workflow/route';

const context = BACKGROUND_CONTEXT;
const later = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const open = async (models = createFixtureModels()) => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-completion-views-'));
  const config = { ...loadConfig({}), database: join(directory, 'state.sqlite') };
  let app = await openFixtureApplication({ config, modelOptions: models.options });

  cleanup.push(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const settle = async (key: string) => {
    const board = await app.harness.snapshot(BoardDoc, app.root.id, context);
    const id = board?.tickets[key];

    if (!id) throw new Error('Missing conversation.');

    await (await app.harness.conversation(id, context))?.waitForIdle(context);

    const dashboard = await app.dashboard();

    const ticket = [...dashboard.tickets, ...(dashboard.chats ?? [])].find(
      (item) => item.key === key,
    );

    if (!ticket?.completion) throw new Error('Conversation did not finish.');

    return { ...ticket, completion: ticket.completion };
  };

  return {
    get app() {
      return app;
    },
    settle,
    restart: async () => {
      await app.close();
      app = await openFixtureApplication({ config, modelOptions: createFixtureModels().options });
    },
    expireSnoozes: (now: number) =>
      app.root.commit(async (tx) => {
        const board = await tx.doc(BoardDoc, app.root.id);
        const tickets = await readTicketStates(tx, board.tickets);

        return readSnoozedTickets(tx, app.root.id, tickets, now);
      }, context),
    status: async (
      ticket: Ticket,
      status: Ticket['status'],
      kind = ticket.kind,
      report = false,
    ) => {
      const board = await app.harness.snapshot(BoardDoc, app.root.id, context);
      const id = board?.tickets[ticket.key];

      if (!id) throw new Error('Missing conversation.');

      await app.root.commit(async (tx) => {
        const doc = await tx.doc(ItemDoc, id);

        if (doc.item) {
          doc.item.status = status;
          doc.item.kind = kind;

          if (report) {
            doc.item.results.push({
              stage: doc.item.stage,
              outcome: 'blocked',
              summary: 'New blocker',
              recordedAt: new Date().toISOString(),
            });
          }
        }
      }, context);
    },
  };
};

test('finished chat stays in Needs you until viewed, persists, and each later answer is unseen again', async () => {
  const fixture = await open();

  const chat = await fixture.app.chats.createChat(
    { content: 'Say hello.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const finished = await fixture.settle(chat.key);
  const view = { key: chat.key, completion: finished.completion.id };

  expect(finished.status).toBe('waiting');
  expect(finished.unseenCompletion).toBe(true);
  expect(priorityItems(await fixture.app.dashboard()).waiting.map((item) => item.key)).toContain(
    chat.key,
  );
  await fixture.app.conversations.snapshot(chat.key);
  await fixture.app.link.linkedNow();
  expect((await fixture.app.dashboard()).chats?.[0]?.unseenCompletion).toBe(true);

  const before = await readCompletionViews({
    harness: () => fixture.app.harness,
    root: () => fixture.app.root,
    context,
  });

  expect(await markCompletionViewed(fixture.app.context, view)).toEqual({ ...view, viewed: true });
  expect(priorityItems(await fixture.app.dashboard()).waiting).toEqual([]);
  await fixture.app.conversations.message(chat.key, 'And again.', 'followUp', 'another-answer');

  const next = await fixture.settle(chat.key);

  expect(next.completion?.id).not.toBe(view.completion);
  expect(next.unseenCompletion).toBe(true);
  expect(await markCompletionViewed(fixture.app.context, view)).toEqual({ ...view, viewed: false });
  expect((await fixture.app.dashboard()).chats?.[0]?.unseenCompletion).toBe(true);
  await fixture.restart();
  expect((await fixture.app.dashboard()).chats?.[0]?.unseenCompletion).toBe(true);
  await markCompletionViewed(fixture.app.context, {
    key: chat.key,
    completion: next.completion.id,
  });
  await clearNotices(fixture.app.notices, { ids: [] });
  await fixture.restart();
  expect((await fixture.app.dashboard()).chats?.[0]?.unseenCompletion).toBeUndefined();
  expect(
    (
      await readCompletionViews({
        harness: () => fixture.app.harness,
        root: () => fixture.app.root,
        context,
      })
    ).trackingSince,
  ).toBe(before.trackingSince);
});

test("a conversation's own snapshot says its answer is unseen until viewed, and a second view stores nothing", async () => {
  const fixture = await open();

  const chat = await fixture.app.chats.createChat(
    { content: 'Say hello.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const finished = await fixture.settle(chat.key);
  const view = { key: chat.key, completion: finished.completion.id };

  const unseen = async () =>
    (await fixture.app.conversations.snapshot(chat.key)).ticket.unseenCompletion;

  expect(await unseen()).toBe(true);
  await markCompletionViewed(fixture.app.context, view);
  expect(await unseen()).toBeUndefined();

  const commits = fixture.app.commits.count;

  expect(await markCompletionViewed(fixture.app.context, view)).toEqual({ ...view, viewed: true });
  expect(fixture.app.commits.count).toBe(commits);
});

test('completed tickets retain presentation separately; blocked and approval cannot be dismissed by viewing', async () => {
  const fixture = await open();

  const chat = await fixture.app.chats.createChat(
    { content: 'A report.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const finished = await fixture.settle(chat.key);

  await fixture.status(finished, 'completed', 'coding');
  expect((await fixture.app.dashboard()).tickets[0]?.unseenCompletion).toBe(true);
  await markCompletionViewed(fixture.app.context, {
    key: chat.key,
    completion: finished.completion.id,
  });
  expect((await fixture.app.conversations.snapshot(chat.key)).ticket.status).toBe('completed');

  for (const status of ['approval', 'blocked'] as const) {
    await fixture.status(finished, status, 'coding');
    expect(
      await markCompletionViewed(fixture.app.context, {
        key: chat.key,
        completion: finished.completion.id,
      }),
    ).toEqual({ key: chat.key, completion: finished.completion.id, viewed: false });
    expect(priorityItems(await fixture.app.dashboard()).waiting.map((item) => item.key)).toEqual([
      chat.key,
    ]);
    expect((await fixture.app.conversations.snapshot(chat.key)).ticket.status).toBe(status);
  }
});

test('a tool round is not a finished response while the primary continues working', async () => {
  const models = createFixtureModels();
  const asked = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<void>();

  // The model's request after the tool round waits until the test lets it answer.
  models.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('bash', { command: 'true' })], { stopReason: 'toolUse' }),
    async () => {
      asked.resolve();
      await answer.promise;

      return fauxAssistantMessage('The final answer.');
    },
  ]);

  const fixture = await open(models);

  cleanup.push(async () => answer.resolve());

  const chat = await fixture.app.chats.createChat(
    { content: 'Check something.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  await asked.promise;

  const snapshot = await fixture.app.conversations.snapshot(chat.key);

  expect(snapshot.ticket.status).toBe('running');
  expect(snapshot.ticket.completion).toBeUndefined();
  expect((await fixture.app.dashboard()).chats?.[0]?.unseenCompletion).toBeUndefined();
  answer.resolve();
  expect((await fixture.settle(chat.key)).unseenCompletion).toBe(true);
});

test('snooze persists on the owner, leaves workflow and unseen state alone, and can be removed or expire', async () => {
  const fixture = await open();

  const chat = await fixture.app.chats.createChat(
    { content: 'A snoozed answer.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const finished = await fixture.settle(chat.key);

  const answer = await snoozeConversation(fixture.app.context, {
    key: chat.key,
    until: later(3600),
  });

  await fixture.app.root.commit((tx) => readSnoozedTickets(tx, fixture.app.root.id, []), context);

  const snoozed = (await fixture.app.dashboard()).chats?.[0];

  expect(answer).toEqual({ key: chat.key, snoozedUntil: snoozed?.snoozedUntil });
  expect(snoozed?.snoozedUntil).toBeDefined();
  expect(snoozed?.unseenCompletion).toBe(true);
  expect(snoozed?.status).toBe(finished.status);
  expect(priorityItems(await fixture.app.dashboard()).waiting).toEqual([]);
  await clearNotices(fixture.app.notices, { ids: [] });
  await fixture.restart();
  expect((await fixture.app.dashboard()).chats?.[0]?.snoozedUntil).toBe(snoozed?.snoozedUntil);
  expect(await snoozeConversation(fixture.app.context, { key: chat.key, seconds: null })).toEqual({
    key: chat.key,
  });
  expect(priorityItems(await fixture.app.dashboard()).waiting.map((item) => item.key)).toEqual([
    chat.key,
  ]);
  await fixture.status(finished, 'completed', 'coding');

  const customUntil = new Date(Date.now() + 5 * 86_400_000).toISOString();

  await snoozeConversation(fixture.app.context, { key: chat.key, until: customUntil });

  const until = (await fixture.app.dashboard()).tickets[0]?.snoozedUntil;

  expect(until).toBe(customUntil);

  if (!until) throw new Error('Missing snooze time.');

  await fixture.expireSnoozes(Date.parse(until));
  expect((await fixture.app.dashboard()).tickets[0]?.snoozedUntil).toBeUndefined();
  expect(priorityItems(await fixture.app.dashboard()).waiting.map((item) => item.key)).toEqual([
    chat.key,
  ]);
});

test('new attention permanently breaks snooze, but the owner can snooze current attention', async () => {
  const fixture = await open();

  const chat = await fixture.app.chats.createChat(
    { content: 'Later please.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const finished = await fixture.settle(chat.key);

  for (const status of ['blocked', 'approval'] as const) {
    await fixture.status(finished, 'running', 'coding');
    await snoozeConversation(fixture.app.context, { key: chat.key, until: later(86_400) });
    await fixture.status(finished, status, 'coding');
    expect((await fixture.app.dashboard()).tickets[0]?.snoozedUntil).toBeUndefined();
    await fixture.status(finished, 'running', 'coding');
    expect((await fixture.app.dashboard()).tickets[0]?.snoozedUntil).toBeUndefined();
    await fixture.status(finished, status, 'coding');
    await snoozeConversation(fixture.app.context, { key: chat.key, until: later(3600) });
    expect(priorityItems(await fixture.app.dashboard()).snoozed.map((item) => item.key)).toEqual([
      chat.key,
    ]);
  }

  await fixture.status(finished, 'blocked', 'coding', true);
  expect((await fixture.app.dashboard()).tickets[0]?.snoozedUntil).toBeUndefined();
});

test('snooze validates times and never mutates a conversation owned by another instance', async () => {
  const owner = await open();
  const other = await open();

  const chat = await other.app.chats.createChat(
    { content: 'Remote work.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  await other.settle(chat.key);
  await expect(
    snoozeConversation(owner.app.context, {
      key: chat.key,
      until: new Date(Date.now() + 3_600_000).toISOString(),
    }),
  ).rejects.toThrow('Conversation not found');
  await expect(
    snoozeConversation(other.app.context, {
      key: chat.key,
      until: new Date(Date.now() - 1000).toISOString(),
    }),
  ).rejects.toThrow('Choose');
  expect(() => parseSnooze({ key: chat.key, seconds: 42 })).toThrow('Choose');
  expect((await other.app.dashboard()).chats?.[0]?.snoozedUntil).toBeUndefined();
});

test('view requests validate input and cannot acknowledge another instance conversation', async () => {
  const owner = await open();
  const other = await open();

  const chat = await other.app.chats.createChat(
    { content: 'Owned elsewhere.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const finished = await other.settle(chat.key);

  await expect(
    markCompletionViewed(owner.app.context, { key: chat.key, completion: finished.completion.id }),
  ).rejects.toThrow('Conversation not found');
  expect(() => parseCompletionView({ key: 'x', completion: 42 })).toThrow('Provide');
  expect((await other.app.dashboard()).chats?.[0]?.unseenCompletion).toBe(true);
});

test('a response the provider refused shows its error until a later answer succeeds', async () => {
  const models = createFixtureModels();

  models.faux.setResponses([
    fauxAssistantMessage([], {
      stopReason: 'error',
      errorMessage:
        '400 {"type":"error","error":{"type":"invalid_request_error","message":"Bad image."}}',
    }),
    fauxAssistantMessage('Fixture response.'),
  ]);

  const fixture = await open(models);

  const chat = await fixture.app.chats.createChat(
    { content: 'Look at this.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  await settleChat(fixture.app, chat.key);
  expect(
    (await fixture.app.dashboard()).chats?.find((item) => item.key === chat.key)?.failure?.message,
  ).toBe('400: Bad image.');
  await fixture.app.conversations.message(chat.key, 'Try again.', 'followUp', 'retry');

  const next = await fixture.settle(chat.key);

  expect(next.failure).toBeUndefined();
});

test('a chat that ends asking the owner needs them until they answer, not until they look', async () => {
  const models = createFixtureModels();
  const options = [{ label: 'Force push' }, { label: 'Wait' }];

  models.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('ask', { question: 'Force push now?', options })], {
      stopReason: 'toolUse',
    }),
    fauxAssistantMessage('Pushed.'),
    fauxAssistantMessage(
      [
        fauxText('Ready.'),
        fauxToolCall('ask', {
          waiting: false,
          options: [{ label: 'Merge it' }, { label: 'Hold' }],
        }),
      ],
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage('Held.'),
  ]);

  const fixture = await open(models);

  const chat = await fixture.app.chats.createChat(
    { content: 'Push it?', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const asked = await fixture.settle(chat.key);

  expect(asked.question).toBe('Force push now?');

  const id = (await fixture.app.harness.snapshot(BoardDoc, fixture.app.root.id, context))?.tickets[
    chat.key
  ];

  if (!id) throw new Error('Missing the chat.');

  const conversation = await fixture.app.harness.conversation(id, context);

  for (let note = 0; note < 60; note += 1) {
    await conversation?.submit(
      { type: 'write', entry: { kind: 'test.note', data: note } },
      context,
    );
  }

  expect((await fixture.app.dashboard()).chats?.[0]?.question).toBe('Force push now?');
  await markCompletionViewed(fixture.app.context, {
    key: chat.key,
    completion: asked.completion.id,
  });

  const viewed = (await fixture.app.dashboard()).chats?.[0];

  expect(viewed?.unseenCompletion).toBeUndefined();
  expect(viewed?.question).toBe('Force push now?');
  expect(priorityItems(await fixture.app.dashboard()).waiting.map((item) => item.key)).toEqual([
    chat.key,
  ]);

  await fixture.app.conversations.message(chat.key, 'Force push', 'followUp', 'answer');

  const answered = await fixture.settle(chat.key);

  expect(answered.completion.id).not.toBe(asked.completion.id);
  expect(answered.question).toBeUndefined();

  await fixture.app.conversations.message(chat.key, 'What next?', 'followUp', 'next');

  const offered = await fixture.settle(chat.key);

  expect(offered.question).toBe('Suggested replies: Merge it · Hold');
  await markCompletionViewed(fixture.app.context, {
    key: chat.key,
    completion: offered.completion.id,
  });

  const { messages } = await fixture.app.conversations.snapshot(chat.key);
  const offer = suggestedReplies(messages)?.id ?? '';

  const routes = mountRoutes(
    '/api',
    createTicketRoutes(fixture.app, () => new Response()),
  );

  const dismiss = (id: string) =>
    routes.request(`/api/tickets/${chat.key}/replies/dismiss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offer: id }),
    });

  expect((await dismiss('an-older-offer')).status).toBe(409);
  expect((await fixture.app.dashboard()).chats?.[0]?.question).toBe(offered.question);

  const dismissed = await dismiss(offer);

  expect(dismissed.status).toBe(200);
  expect(((await dismissed.json()) as Ticket).dismissedReplies).toBe(offer);
  expect((await dismiss(offer)).status).toBe(200);

  const cleared = (await fixture.app.dashboard()).chats?.[0];

  expect(cleared?.question).toBeUndefined();
  expect(cleared?.dismissedReplies).toBe(offer);
  expect(priorityItems(await fixture.app.dashboard()).waiting).toEqual([]);
  await fixture.app.conversations.message(chat.key, 'Hold', 'followUp', 'hold');
  expect((await fixture.settle(chat.key)).question).toBeUndefined();
});
