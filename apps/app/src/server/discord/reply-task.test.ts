import { afterEach, expect, spyOn, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';

import type { IdleChatWait } from '@/server/chats/read-turn';
import type { ChatTurn } from '@/server/chats/turn';
import { createTaskClock } from '@/server/runtime/task-clock.fixture';

import type { DiscordGateway } from './gateway';
import { createDiscordReplyTask, type DiscordReplyInput } from './reply-task';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// Two pieces, since Discord takes 2000 characters a message.
const FIRST = 'a'.repeat(1500);
const SECOND = 'b'.repeat(1500);

const fakeGateway = (send: DiscordGateway['send']): DiscordGateway => ({
  start: async () => 'Visor#0001',
  close: async () => {},
  send,
  sendVoice: async () => {},
  typing: async () => {},
  react: async () => {},
  openThread: async () => 'thread',
  isDm: async () => true,
  openDm: async () => 'dm',
});

const finished = async (): Promise<ChatTurn> => ({
  status: 'completed',
  messages: [{ id: 'reply', role: 'assistant', text: `${FIRST}\n\n${SECOND}` }],
});

const openReplies = async (
  gateway: DiscordGateway,
  openHome: (chat: string) => Promise<string | undefined> = async () => 'dm',
  chat: { readTurn: () => Promise<ChatTurn>; waitForIdle: IdleChatWait } = {
    readTurn: finished,
    waitForIdle: async () => true,
  },
) => {
  const storage = new MemoryStorage();
  const registry = createRegistry();
  const clock = createTaskClock();
  const replied: [string, string, string | undefined][] = [];

  const task = createDiscordReplyTask({
    gateway: () => gateway,
    openHome,
    ...chat,
    speak: async () => undefined,
    replied: async (...reply) => replied.push(reply),
  });

  registry.install(defineExtension({ name: 'discord', tasks: [task] }));

  const open = async () => {
    const harness = await Harness.open(
      storage,
      { registry, models: createModels(), now: clock.now },
      context,
    );

    const stop = clock.start(harness);

    cleanup.push(async () => {
      stop();
      await harness.close(context);
    });

    return harness;
  };

  const harness = await open();
  const root = await harness.root(context);

  const reply = (input: Omit<DiscordReplyInput, 'chat'>) =>
    root.commit(
      (tx) =>
        tx.createTask(
          task,
          { chat: 'chat-1', ...input },
          { ownership: { kind: 'conversation' }, background: true },
        ),
      context,
    );

  return { harness, storage, open, reply, clock, replied };
};

test('a reply waits for the chat to settle without committing while it works', async () => {
  const sent: string[] = [];
  const settled = Promise.withResolvers<boolean>();
  const waiting = Promise.withResolvers<void>();
  let working = true;

  const { harness, reply, clock } = await openReplies(
    fakeGateway(async (_channel, text) => {
      sent.push(text);
    }),
    undefined,
    {
      readTurn: async () => (working ? { status: 'running', messages: [] } : finished()),
      waitForIdle: async () => {
        waiting.resolve();

        return settled.promise;
      },
    },
  );

  let commits = 0;
  const observation = harness.observeCommits({ advance: () => commits++, end: () => {} });

  cleanup.push(async () => observation.detach());

  const id = await reply({ channel: 'dm' });

  await waiting.promise;

  const before = commits;

  // The clock moves on and wakes the Harness a few times, and nothing commits meanwhile.
  for (let tick = 0; tick < 3; tick++) await clock.next();

  expect(commits).toBe(before);

  working = false;
  settled.resolve(true);

  expect((await harness.waitForTask(id, context)).state.outcome).toMatchObject({
    status: 'completed',
  });
  expect(sent).toEqual([FIRST, SECOND]);
});

test('a piece that fails to send ends the reply with a warning', async () => {
  const sent: string[] = [];
  const reactions: string[] = [];

  const { harness, reply, replied } = await openReplies({
    ...fakeGateway(async (_channel, text) => {
      if (sent.length === 1) throw new Error('Discord is down.');

      sent.push(text);
    }),
    react: async (_channel, _message, emoji, add) => {
      if (add) reactions.push(emoji);
    },
  });

  const id = await reply({
    channel: 'dm',
    source: { channel: 'dm', message: 'm1' },
    asked: 'm1',
  });

  expect((await harness.waitForTask(id, context)).state.outcome).toMatchObject({
    status: 'failed',
    error: { message: 'Discord is down.' },
  });
  expect(sent).toEqual([FIRST]);
  expect(reactions).toEqual(['⚠️']);
  // The owner never got it, so Needs you and push take it back.
  expect(replied).toEqual([['chat-1', 'm1', undefined]]);
});

test("a reply to the owner's message says it went out, and a cron's report says nothing", async () => {
  const { harness, reply, replied } = await openReplies(fakeGateway(async () => {}));

  const asked = await reply({ channel: 'dm', asked: 'm2' });

  await harness.waitForTask(asked, context);
  expect(replied).toEqual([['chat-1', 'm2', expect.any(String)]]);

  const report = await reply({ home: { title: 'Morning report', dm: true } });

  await harness.waitForTask(report, context);
  expect(replied).toHaveLength(1);
});

test('a restart mid-reply picks up at the piece it was on', async () => {
  const sent: string[] = [];
  const stuck = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();

  const { harness, storage, open, reply } = await openReplies(
    fakeGateway(async (_channel, text) => {
      sent.push(text);

      if (text === SECOND && sent.length === 2) {
        entered.resolve();
        await stuck.promise;
      }
    }),
  );

  const id = await reply({ channel: 'dm' });

  await entered.promise;

  // The backend stops while Discord still has the second piece, so it never hears back.
  const keepStorage = spyOn(storage, 'close').mockResolvedValue(undefined);
  const closing = harness.close(context);

  stuck.resolve();
  await closing;
  keepStorage.mockRestore();

  const reopened = await open();

  reopened.resume();

  expect((await reopened.waitForTask(id, context)).state.outcome).toEqual({
    status: 'completed',
    result: 'posted',
  });
  // The first piece isn't posted again; the one in flight may be.
  expect(sent).toEqual([FIRST, SECOND, SECOND]);
});
