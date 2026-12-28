import { afterEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';

import { createChatTurnReader, idleChatWait } from '~/server/chats/read-turn';
import type { IdleChatWait } from '~/server/chats/read-turn';
import type { ChatTurn } from '~/server/chats/turn';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createTaskClock } from '~/server/runtime/task-clock.fixture';
import { BoardDoc } from '~/server/workflow/documents';

import type { DiscordGateway } from './gateway';
import { createDiscordReplyTask } from './reply-task';
import type { DiscordReplyInput } from './reply-task';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanup.splice(0).reverse()) await close();
});

// Two pieces, since Discord takes 2000 characters a message.
const FIRST = 'a'.repeat(1500);
const SECOND = 'b'.repeat(1500);

const fakeGateway = (send: DiscordGateway['send']): DiscordGateway => ({
  start: async () => 'Visor#0001',
  owner: async () => undefined,
  close: async () => {},
  send,
  sendVoice: async () => {},
  reply: async () => {},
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
    reach: async () => () => undefined,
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

  for (let tick = 0; tick < 3; tick++) await clock.next();

  expect(commits).toBe(before);

  working = false;
  settled.resolve(true);

  expect((await harness.waitForTask(id, context)).state.outcome).toMatchObject({
    status: 'completed',
  });
  expect(sent).toEqual([FIRST, SECOND]);
});

const openReviewingChat = async (
  waitForReview = () => fauxAssistantMessage('Waiting for the review.'),
) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-discord-reply-'));
  const { options, faux } = createFixtureModels();
  const review = Promise.withResolvers<void>();

  faux.setResponses(
    Array.from({ length: 10 }, () => async (transcript: { messages: unknown[] }) => {
      const said = JSON.stringify(transcript.messages);
      const last = JSON.stringify(transcript.messages.at(-1));

      if (said.includes('Review the change.') && !said.includes('Get this reviewed.')) {
        await review.promise;

        return fauxAssistantMessage('Looks good to me.');
      }

      if (last.includes('Looks good to me.')) return fauxAssistantMessage('Reviewed.');

      if (last.includes('hand_off')) return waitForReview();

      return fauxAssistantMessage(
        fauxToolCall('hand_off', {
          action: 'subagent',
          role: 'reviewer',
          prompt: 'Review the change.',
          background: true,
        }),
        { stopReason: 'toolUse' },
      );
    }),
  );

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      agentsRoot: join(root, 'global-agents'),
      database: join(root, 'state.sqlite'),
    },
    modelOptions: options,
  });

  cleanup.push(async () => {
    review.resolve();
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat(
    { content: 'Get this reviewed.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  const chats = {
    harness: () => app.harness,
    engine: () => ({
      conversationFor: async (chat: string) => {
        const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[chat];
        const conversation = id && (await app.harness.conversation(id, context));

        if (!conversation) throw new Error(`No conversation for ${chat}.`);

        return conversation;
      },
    }),
  };

  return { app, key, chats, open: () => review.resolve() };
};

test('a reply waits out a background subagent without committing, then posts the turn after its report', async () => {
  const { app, key, chats, open } = await openReviewingChat();
  const readTurn = createChatTurnReader(chats);
  const waitForIdle = idleChatWait(chats);
  const waiting = Promise.withResolvers<void>();
  const sent: string[] = [];

  await eventually(
    async () => {
      const snapshot = await app.conversations.snapshot(key);

      return (
        snapshot.messages.at(-1)?.text === 'Waiting for the review.' && !snapshot.responseActivity
      );
    },
    { message: 'Timed out waiting for the primary to wait.' },
  );

  const turn = await readTurn(key);

  expect(turn.status).toBe('running');

  const { harness, reply, clock } = await openReplies(
    fakeGateway(async (_channel, text) => {
      sent.push(text);
    }),
    undefined,
    {
      readTurn: () => readTurn(key),
      waitForIdle: (_chat, ...wait) => {
        waiting.resolve();

        return waitForIdle(key, ...wait);
      },
    },
  );

  let commits = 0;
  const observation = harness.observeCommits({ advance: () => commits++, end: () => {} });

  cleanup.push(async () => observation.detach());

  const id = await reply({ channel: 'dm', after: turn.messages.at(-1)?.id });

  await waiting.promise;

  const before = commits;

  for (let tick = 0; tick < 3; tick++) await clock.next();

  expect(commits).toBe(before);

  open();

  expect((await harness.waitForTask(id, context)).state.outcome).toMatchObject({
    status: 'completed',
  });
  expect(sent.join('\n')).toContain('Reviewed.');
  expect(sent.join('\n')).not.toContain('Waiting for the review.');
});

test('a chat that asks the owner while its background subagent works is ready to reply', async () => {
  const { key, chats } = await openReviewingChat(() =>
    fauxAssistantMessage(
      fauxToolCall('ask', { question: 'Ship it?', options: [{ label: 'Yes' }, { label: 'No' }] }),
      { stopReason: 'toolUse' },
    ),
  );

  expect(await idleChatWait(chats)(key, 10_000, context)).toBe(true);

  const turn = await createChatTurnReader(chats)(key);

  expect(turn.status).toBe('waiting');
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

test("a reply waits for a chat that can't be read right now, then goes out", async () => {
  const sent: string[] = [];
  let reads = 0;

  const { harness, reply, replied } = await openReplies(
    fakeGateway(async (_channel, text) => {
      sent.push(text);
    }),
    undefined,
    {
      readTurn: async () => {
        if (++reads === 1) throw new RequestError('unavailable', 'Its VM didn’t answer.');

        return finished();
      },
      waitForIdle: async () => true,
    },
  );

  const id = await reply({ channel: 'dm', asked: 'm1' });

  expect((await harness.waitForTask(id, context)).state.outcome).toMatchObject({
    status: 'completed',
  });
  expect(sent).toEqual([FIRST, SECOND]);
  expect(replied).toEqual([['chat-1', 'm1', expect.any(String)]]);
});

test.each([
  ["can't be read for too long", new RequestError('unavailable', 'Its VM didn’t answer.'), 2],
  ['is gone', new RequestError('not-found', 'That VM is gone.'), 1],
])('a reply from a chat that %s ends with a warning', async (_, error, tries) => {
  const reactions: string[] = [];
  let reads = 0;

  const { harness, reply, replied } = await openReplies(
    {
      ...fakeGateway(async () => {}),
      react: async (_channel, _message, emoji, add) => {
        if (add) reactions.push(emoji);
      },
    },
    undefined,
    {
      readTurn: async () => {
        if (++reads === 2) setSystemTime(Date.now() + 10 * 60_000);

        throw error;
      },
      waitForIdle: async () => true,
    },
  );

  const id = await reply({
    channel: 'dm',
    source: { channel: 'dm', message: 'm1' },
    asked: 'm1',
  });

  expect((await harness.waitForTask(id, context)).state.outcome).toMatchObject({
    status: 'failed',
    error: { message: error.message },
  });
  expect(reads).toBe(tries);
  expect(reactions).toEqual(['⚠️']);
  expect(replied).toEqual([['chat-1', 'm1', undefined]]);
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
  expect(sent).toEqual([FIRST, SECOND, SECOND]);
});
