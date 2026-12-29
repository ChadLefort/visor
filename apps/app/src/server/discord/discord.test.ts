import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { needsOwner } from '@visor/shared/chats/ticket';
import { DiscordUpdateSchema } from '@visor/shared/integrations/discord';
import { RequestError } from '@visor/shared/responses';
import { voiceMessage } from '@visor/shared/speech/speech';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createTaskClock } from '~/server/runtime/task-clock.fixture';
import type { Speech } from '~/server/speech/speech';

import type { DiscordConfig } from './config';
import { TakenElsewhere } from './gateway';
import type {
  DiscordButton,
  DiscordChoice,
  DiscordGateway,
  DiscordHandlers,
  DiscordInbound,
} from './gateway';

const OWNER = '100000000000000001';
const TOKEN = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(27)}`;
const REPLY = 'Fixture response. No external action or verified evidence.';
const STRANGER_REPLY = "Visor only responds to the Discord account it's connected to.";
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fakeRecords = () => ({
  sent: [] as { channel: string; text: string; buttons?: DiscordButton[]; files?: string[] }[],
  tokens: [] as string[],
  threads: [] as { channel: string; name: string; message?: string }[],
  replies: [] as { channel: string; message: string; text: string }[],
  reactions: [] as string[],
  declined: [] as string[],
  voices: [] as { channel: string; seconds: number }[],
  settled: [] as (boolean | 'ignored')[],
  life: {
    starts: 0,
    closes: 0,
    failSends: false,
    takenElsewhere: false,
    owner: OWNER as string | undefined,
    failOwner: false,
  },
});

type FakeRecords = ReturnType<typeof fakeRecords>;

const fakeGateway = (
  { sent, threads, replies, reactions, voices, life }: FakeRecords,
  connect: (handlers: DiscordHandlers) => void,
): DiscordGateway => ({
  owner: async () => {
    if (life.failOwner) throw new Error('Discord is down.');

    return life.owner;
  },
  start: async (next) => {
    connect(next);
    life.starts++;
    // oxlint-disable-next-line visor/test-sleeps -- A turn of the event loop, not a wait for something.
    await Bun.sleep(0);

    return 'Visor#0001';
  },
  send: async (channel, text, buttons, files) => {
    if (life.failSends) throw new Error('Discord is down.');

    sent.push({
      channel,
      text,
      ...(buttons?.length ? { buttons } : {}),
      ...(files?.paths.length ? { files: files.paths } : {}),
    });
  },
  reply: async (channel, message, text) => {
    replies.push({ channel, message, text });
  },
  sendVoice: async (channel, voice) => {
    voices.push({ channel, seconds: voice.seconds });
  },
  typing: async () => {},
  react: async (channel, message, emoji, on) => {
    reactions.push(`${on ? '+' : '-'}${emoji} ${channel}/${message}`);
  },
  openThread: async (channel, name, message) => {
    if (message && life.takenElsewhere) throw new TakenElsewhere();

    threads.push({ channel, name, message });

    return `thread-${threads.length}`;
  },
  isDm: async (channel) => channel.startsWith('dm-'),
  openDm: async (user) => `dm-${user}`,
  close: async () => {
    life.closes++;
  },
});

const fakeDiscord = () => {
  const records = fakeRecords();

  let handlers: DiscordHandlers = {
    accepts: async () => true,
    message: () => {},
    declined: () => {},
    choice: () => {},
    connection: () => {},
  };

  const gateway = fakeGateway(records, (next) => {
    handlers = next;
  });

  let id = 0;

  const say = (message: Partial<DiscordInbound> & { content: string; channelId: string }) => {
    const inbound = {
      id: String(++id),
      dm: message.channelId.startsWith('dm-'),
      thread: message.channelId.startsWith('thread-'),
      authorId: OWNER,
      mentioned: false,
      images: [],
      ...message,
    };

    void handlers.accepts(inbound.authorId).then((accepted) => {
      if (accepted) {
        handlers.message(inbound);
      } else {
        records.declined.push(inbound.id);
        handlers.declined(inbound);
      }
    });
  };

  const press = (choice: Pick<DiscordChoice, 'channelId' | 'buttonId'> & { authorId?: string }) =>
    handlers.choice({
      id: `press-${++id}`,
      authorId: OWNER,
      ...choice,
      settle: async (chosen) => {
        records.settled.push(chosen);
      },
      ignore: async () => {
        records.settled.push('ignored');
      },
    });

  const connection = (connected: boolean) => handlers.connection(connected);

  return { gateway, ...records, say, press, connection };
};

const CLIP = 'c'.repeat(32);

const fakeStatus = {
  folder: '',
  hearing: true,
  speaking: true,
  voice: 'glados' as const,
  voices: [{ id: 'glados' as const, name: 'GLaDOS', description: '', sample: '', installed: true }],
  missing: [],
};

const fakeDictation = {
  model: 'base.en' as const,
  installed: [],
  installing: [],
  state: 'unavailable' as const,
};

const fakeSpeech: Speech = {
  status: async () => ({ ...fakeStatus, dictation: fakeDictation }),
  recentStatus: () => ({ ...fakeStatus, dictationModels: [], dictationTools: false }),
  hear: async () => ({
    text: 'Is it wet out front?',
    clip: { id: CLIP, seconds: 3, waveform: '' },
  }),
  speak: async () => ({ audio: new Uint8Array(4), seconds: 2, waveform: '' }),
  speakClip: async () => ({ id: CLIP, seconds: 2, waveform: '' }),
  dictate: async () => ({ text: '' }),
  dictationStatus: async () => fakeDictation,
  installDictation: () => undefined,
  clip: async () => undefined,
  clipAudio: () => undefined,
};

const openDiscordApp = async (
  bot: DiscordConfig = { token: TOKEN },
  script?: Parameters<ReturnType<typeof createFixtureModels>['faux']['setResponses']>[0],
  speech?: Speech,
) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-discord-'));
  const { options, faux } = createFixtureModels();

  if (script) faux.setResponses(script);

  const discord = fakeDiscord();
  const clock = createTaskClock();

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
    secrets: createMemorySecretRows({ discord: bot }),
    speech: () => speech ?? fakeSpeech,
    now: clock.now,
    discordGateway: (token) => {
      discord.tokens.push(token);

      return discord.gateway;
    },
  });

  const stopClock = clock.start(app.harness);

  cleanup.push(async () => {
    stopClock();
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  if (bot.token) await eventually(async () => (await app.dashboard()).discord?.connected);

  return { app, discord };
};

type DiscordApp = Awaited<ReturnType<typeof openDiscordApp>>['app'];

const runChat = async (app: DiscordApp, key: string | undefined) =>
  (await app.dashboard()).chats?.find((chat) => chat.key === key) ??
  (await app.archived({ keys: [key ?? ''], limit: 1 })).items[0];

const chatInVm = (app: DiscordApp, key: string, error: RequestError) => {
  const holds = spyOn(app.vmVisors, 'holds').mockImplementation(async (chat) => chat === key);
  const readTurn = spyOn(app.vmVisors, 'readTurn').mockRejectedValue(error);

  return () => {
    holds.mockRestore();
    readTurn.mockRestore();
  };
};

const replyWaiting = (app: Awaited<ReturnType<typeof openDiscordApp>>['app']) =>
  eventually(async () =>
    (await app.harness.inspect(BACKGROUND_CONTEXT)).tasks.some(({ record, state }) => {
      const checkpoint = record.state.status === 'sleeping' ? record.state.checkpoint : undefined;

      return (
        record.kind === 'durable.discord-reply' &&
        state.kind === 'sleeping' &&
        z.object({ phase: z.literal('post') }).safeParse(checkpoint).success
      );
    }),
  );

const waitForPosts = async (sent: unknown[], count: number) => {
  await eventually(() => sent.length >= count);

  expect(sent.length).toBe(count);
};

const textOf = (message: TranscriptContext['messages'][number]) =>
  typeof message.content === 'string'
    ? message.content
    : message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');

const dinnerQuestion = (transcript: TranscriptContext) => {
  const last = transcript.messages.at(-1);

  if (last?.role === 'user' && textOf(last) === 'Something vegetarian.') {
    return fauxAssistantMessage('Lentil curry it is.');
  }

  if (last?.role === 'toolResult') return fauxAssistantMessage('');

  return fauxAssistantMessage(
    fauxToolCall('ask', {
      question: 'What kind of dinner?',
      options: [
        { label: 'Something vegetarian.', description: 'No meat tonight' },
        { label: 'Anything quick.' },
      ],
    }),
    { stopReason: 'toolUse' },
  );
};

describe('discord conversations', () => {
  test('a DM is a chat in the app, and the next DM continues it until /new', async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'dm-1', content: 'What should I cook tonight?' });
    await waitForPosts(discord.sent, 1);

    discord.say({ channelId: 'dm-1', content: 'Something vegetarian.' });
    await waitForPosts(discord.sent, 2);

    const [chat] = (await app.dashboard()).chats ?? [];

    expect(discord.sent).toEqual([
      { channel: 'dm-1', text: REPLY },
      { channel: 'dm-1', text: REPLY },
    ]);
    expect(discord.reactions.slice(0, 3)).toEqual(['+👀 dm-1/1', '-👀 dm-1/1', '+✅ dm-1/1']);
    expect(chat?.summary).toBe('What should I cook tonight?');
    expect(chat && needsOwner({ ...chat, unseenCompletion: true })).toBe(false);
    expect(chat).toMatchObject({ origin: 'discord', repliedThere: true });
    expect(
      (await app.conversations.snapshot(chat?.key ?? '')).messages.filter(
        (message) => message.role === 'user',
      ),
    ).toHaveLength(2);

    discord.say({ channelId: 'dm-1', content: '/new' });
    await waitForPosts(discord.sent, 3);
    discord.say({ channelId: 'dm-1', content: 'Plan my week.' });
    await waitForPosts(discord.sent, 4);

    expect((await app.dashboard()).chats).toHaveLength(2);
  });

  test("answers only the bot's owner, even in the owner's own thread", async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'general', content: 'Owner thread.', mentioned: true });
    await waitForPosts(discord.sent, 1);
    discord.say({ channelId: 'thread-1', content: 'Guest joins in.', authorId: '2002' });
    discord.say({ channelId: 'dm-1', content: 'Owner here.' });
    await waitForPosts(discord.sent, 2);

    expect(discord.sent.map((post) => post.channel)).toEqual(['thread-1', 'dm-1']);

    const thread = (await app.dashboard()).chats?.find((chat) => chat.summary === 'Owner thread.');

    expect(
      (await app.conversations.snapshot(thread?.key ?? '')).messages.some(
        ({ text }) => text === 'Guest joins in.',
      ),
    ).toBe(false);
  });

  test('someone else who talks to Visor hears once an hour that it answers another account', async () => {
    const { app, discord } = await openDiscordApp();
    const guest = { authorId: '2002', content: 'Hello?' };

    discord.say({ ...guest, id: 'first', channelId: 'general', mentioned: true });
    discord.say({ ...guest, id: 'again', channelId: 'general', mentioned: true });
    discord.say({ ...guest, id: 'chatter', channelId: 'general', authorId: '2003' });
    discord.say({ ...guest, id: 'direct', channelId: 'dm-2' });
    discord.press({ channelId: 'general', buttonId: 'pi-answer:chat:tag:0', authorId: '2002' });
    discord.say({ channelId: 'dm-1', content: 'Owner here.' });
    await waitForPosts(discord.sent, 1);

    expect(discord.replies).toEqual([
      { channel: 'general', message: 'first', text: STRANGER_REPLY },
      { channel: 'dm-2', message: 'direct', text: STRANGER_REPLY },
    ]);
    expect(discord.settled).toEqual(['ignored']);
    expect(discord.threads).toEqual([]);
    expect((await app.dashboard()).chats).toHaveLength(1);
  });

  test("answers nobody, and Settings says why, when Discord doesn't say who owns the bot", async () => {
    const { app, discord } = await openDiscordApp();

    discord.life.owner = undefined;
    await app.discord.save({});
    discord.say({ channelId: 'dm-1', content: 'Owner here.' });
    discord.say({ channelId: 'general', content: 'Anyone?', mentioned: true });
    discord.say({ channelId: 'general', content: 'Me?', mentioned: true, authorId: '2002' });
    await eventually(() => discord.declined.length === 3);

    expect(discord.sent).toEqual([]);
    expect(discord.replies).toEqual([]);
    expect((await app.dashboard()).chats ?? []).toEqual([]);
    expect(app.discord.settings().status?.error).toContain("didn't say who owns the bot");
  });

  test('answers its owner once Discord can be asked who that is, without a restart', async () => {
    const { app, discord } = await openDiscordApp();

    discord.life.failOwner = true;
    await app.discord.save({});
    discord.say({ channelId: 'dm-1', content: 'Too early.' });
    await eventually(() => discord.declined.length === 1);
    expect(discord.sent).toEqual([]);
    expect(app.discord.settings().status?.error).toContain("couldn't ask Discord who owns the bot");

    discord.life.failOwner = false;
    discord.say({ channelId: 'dm-1', content: 'Owner here.' });
    await waitForPosts(discord.sent, 1);
    expect(app.discord.settings().status?.error).toBeUndefined();
  });

  test('never takes its owner for a stranger when Discord says who that is a moment too late', async () => {
    const { app, discord } = await openDiscordApp();
    const down = new Error('Discord is down.');

    spyOn(discord.gateway, 'owner').mockRejectedValueOnce(down).mockRejectedValueOnce(down);
    await app.discord.save({});
    discord.say({ channelId: 'dm-1', content: 'Too early.' });
    await eventually(() => discord.declined.length === 1);

    discord.say({ channelId: 'dm-1', content: 'Owner here.' });
    await waitForPosts(discord.sent, 1);
    expect(discord.replies).toEqual([]);
  });

  test("a chat whose VM can't be reached keeps its place, and one that's gone makes way for a new one", async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'dm-1', content: 'Plan my week.' });
    await waitForPosts(discord.sent, 1);

    const [chat] = (await app.dashboard()).chats ?? [];
    const key = chat?.key ?? '';
    const answers = chatInVm(app, key, new RequestError('unavailable', 'Its VM didn’t answer.'));

    discord.say({ channelId: 'dm-1', content: 'Start with Monday.' });
    await waitForPosts(discord.sent, 2);
    expect(discord.sent[1]?.text).toBe("Visor couldn't take that: Its VM didn’t answer.");

    answers();
    discord.say({ channelId: 'dm-1', content: 'Start with Tuesday.' });
    await waitForPosts(discord.sent, 3);
    expect((await app.dashboard()).chats).toHaveLength(1);
    expect((await app.conversations.snapshot(key)).messages.map(({ text }) => text)).toContain(
      'Start with Tuesday.',
    );

    chatInVm(app, key, new RequestError('not-found', 'That VM is gone.'));
    discord.say({ channelId: 'dm-1', content: 'Plan my month.' });
    await waitForPosts(discord.sent, 4);
    expect(discord.sent[3]?.text).toBe(REPLY);
    expect((await app.dashboard()).chats).toHaveLength(2);
  });

  test('a message Discord delivers twice is answered once', async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ id: 'twice', channelId: 'general', content: 'Is it up?', mentioned: true });
    discord.say({ id: 'twice', channelId: 'general', content: 'Is it up?', mentioned: true });
    await waitForPosts(discord.sent, 1);
    discord.say({ channelId: 'dm-1', content: 'And now?' });
    await waitForPosts(discord.sent, 2);

    expect(discord.threads).toEqual([{ channel: 'general', name: 'Is it up?', message: 'twice' }]);
    expect(discord.sent.map((post) => post.channel)).toEqual(['thread-1', 'dm-1']);
    expect((await app.dashboard()).chats).toHaveLength(2);
  });

  test('a mention another session of the bot already threaded is left to it, without a word', async () => {
    const { app, discord } = await openDiscordApp();

    discord.life.takenElsewhere = true;
    discord.say({ channelId: 'general', content: 'Is it up?', mentioned: true });
    discord.say({ channelId: 'dm-1', content: 'And now?' });
    await waitForPosts(discord.sent, 1);

    expect(discord.sent.map((post) => post.channel)).toEqual(['dm-1']);
    expect(discord.reactions.filter((reaction) => reaction.includes('general'))).toEqual([]);
    expect((await app.dashboard()).chats).toHaveLength(1);
  });

  test('in a server only a mention opens a thread, and the thread carries on without one', async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'general', content: 'Talking amongst ourselves.' });
    discord.say({ channelId: 'dm-2', content: 'Let me in.', authorId: '2002' });
    discord.say({ channelId: 'general', content: 'Is the server healthy?', mentioned: true });
    await waitForPosts(discord.sent, 1);
    discord.say({ channelId: 'thread-1', content: 'And the backups?' });
    await waitForPosts(discord.sent, 2);

    expect(discord.threads).toEqual([
      { channel: 'general', name: 'Is the server healthy?', message: '3' },
    ]);
    expect(discord.sent.map((post) => post.channel)).toEqual(['thread-1', 'thread-1']);
    expect((await app.dashboard()).chats).toHaveLength(1);
  });
});

describe('discord crons', () => {
  test('a cron set to post to Discord sends its reply to a thread in the home channel', async () => {
    const { app, discord } = await openDiscordApp({
      token: TOKEN,
      homeChannel: 'home',
    });

    const cron = await app.crons.createCron({
      name: 'Morning briefing',
      prompt: 'Summarize the day.',
      schedule: { kind: 'weekly', days: [1], times: ['07:00'] },
      timeZone: 'UTC',
      discord: true,
      enabled: false,
    });

    const { runs } = await app.crons.runCron(cron.id);

    expect(discord.threads).toEqual([{ channel: 'home', name: 'Morning briefing' }]);
    await waitForPosts(discord.sent, 1);

    expect(discord.threads).toEqual([{ channel: 'home', name: 'Morning briefing' }]);
    expect(discord.sent).toEqual([{ channel: 'thread-1', text: REPLY }]);

    const run = await runChat(app, runs[0]?.chat);

    expect(run?.origin).toBe('cron');
    expect(run?.repliedThere).toBeUndefined();
    expect(run && needsOwner({ ...run, unseenCompletion: true })).toBe(true);
  });

  test('a cron set to DM sends its reply to the owner, and a reply there continues its chat', async () => {
    const { app, discord } = await openDiscordApp({
      token: TOKEN,
      homeChannel: 'home',
    });

    const cron = await app.crons.createCron({
      name: 'Morning briefing',
      prompt: 'Summarize the day.',
      schedule: { kind: 'weekly', days: [1], times: ['07:00'] },
      timeZone: 'UTC',
      discord: true,
      discordDm: true,
      enabled: false,
    });

    const { runs } = await app.crons.runCron(cron.id);

    await waitForPosts(discord.sent, 1);

    expect(discord.threads).toEqual([]);
    expect(discord.sent).toEqual([{ channel: `dm-${OWNER}`, text: REPLY }]);

    discord.say({ channelId: `dm-${OWNER}`, content: 'Thanks' });
    await waitForPosts(discord.sent, 2);

    const run = await runChat(app, runs[0]?.chat);
    const { chats = [], archivedCount } = await app.dashboard();

    expect(chats.length + archivedCount).toBe(1);
    expect(run?.origin).toBe('cron');
    expect(run && needsOwner({ ...run, unseenCompletion: true })).toBe(true);
  });

  test('a cron that runs while Discord reconnects posts once it is back', async () => {
    const { app, discord } = await openDiscordApp();

    const cron = await app.crons.createCron({
      name: 'Morning briefing',
      prompt: 'Summarize the day.',
      schedule: { kind: 'weekly', days: [1], times: ['07:00'] },
      timeZone: 'UTC',
      discord: true,
      discordDm: true,
      enabled: false,
    });

    discord.connection(false);
    await app.crons.runCron(cron.id);
    await replyWaiting(app);

    expect(discord.sent).toEqual([]);

    discord.connection(true);
    await waitForPosts(discord.sent, 1);

    expect(discord.sent).toEqual([{ channel: `dm-${OWNER}`, text: REPLY }]);
  });
});

describe('discord voice', () => {
  test("a voice note goes to Discord as a voice message after the reply's text", async () => {
    const { discord } = await openDiscordApp(undefined, [
      fauxAssistantMessage([fauxToolCall('tool_search', { query: 'voice note' })], {
        stopReason: 'toolUse',
      }),
      fauxAssistantMessage([fauxToolCall('voice_note', { text: 'Coffee is a hypothesis.' })], {
        stopReason: 'toolUse',
      }),
      fauxAssistantMessage('Good morning.'),
    ]);

    discord.say({ channelId: 'dm-note', content: 'Morning' });
    await waitForPosts(discord.sent, 1);

    await eventually(() => discord.voices.length);

    expect(discord.sent).toEqual([{ channel: 'dm-note', text: 'Good morning.' }]);
    expect(discord.voices).toEqual([{ channel: 'dm-note', seconds: 2 }]);
  });

  test('a voice message is heard as text, and the reply comes back as a voice message too', async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'dm-voice', content: '', audio: new Uint8Array([1, 2, 3]) });
    await waitForPosts(discord.sent, 1);

    const chat = (await app.dashboard()).chats?.[0];

    expect(chat?.description).toBe(voiceMessage('Is it wet out front?', CLIP));
    expect(discord.sent).toEqual([{ channel: 'dm-voice', text: REPLY }]);

    await eventually(() => discord.voices.length);

    expect(discord.voices).toEqual([{ channel: 'dm-voice', seconds: 2 }]);
  });

  test("a voice message where Visor isn't talked to is never transcribed", async () => {
    let heard = 0;

    const speech = {
      ...fakeSpeech,
      hear: (audio: Uint8Array) => (heard++, fakeSpeech.hear(audio)),
    };

    const { discord } = await openDiscordApp(undefined, undefined, speech);

    discord.say({ channelId: 'general', content: '', audio: new Uint8Array([1, 2, 3]) });
    discord.say({ channelId: 'dm-1', content: 'Hello' });
    await waitForPosts(discord.sent, 1);

    expect(heard).toBe(0);
    expect(discord.sent).toEqual([{ channel: 'dm-1', text: REPLY }]);
  });
});

describe('discord replies', () => {
  test("a reply's local pictures go to Discord as files, and chats hear how to send them", async () => {
    const pictures = await mkdtemp(join(tmpdir(), 'visor-pictures-'));
    const door = join(pictures, 'front door.jpg');
    const systems: string[] = [];

    cleanup.push(() => rm(pictures, { recursive: true, force: true }));
    await writeFile(door, 'jpeg');

    const { discord } = await openDiscordApp(undefined, [
      (context: TranscriptContext) => {
        systems.push(JSON.stringify(context.messages.filter(({ role }) => role === 'system')));

        return fauxAssistantMessage(
          `It's dry out front.\n\n![Front door](${door.replace(' ', '%20')})\n\n![Radar](https://radar.test/now.png)`,
        );
      },
    ]);

    discord.say({ channelId: 'dm-pictures', content: 'Is it wet out front?' });
    await waitForPosts(discord.sent, 1);

    expect(systems[0]).toContain('show a picture as a Markdown image with its full local path');
    expect(discord.sent).toEqual([
      {
        channel: 'dm-pictures',
        text: "It's dry out front.\n\n[Radar](https://radar.test/now.png)",
        files: [door],
      },
    ]);
  });

  test("a reply that can't be posted marks the message with ⚠️, and Needs you and push take it back", async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'dm-1', content: 'What should I cook tonight?' });
    await waitForPosts(discord.sent, 1);

    const [chat] = (await app.dashboard()).chats ?? [];

    expect(await app.discord.chats()).toEqual(new Set([chat?.key]));

    discord.life.failSends = true;
    discord.say({ channelId: 'dm-1', content: 'Are you there?' });

    await eventually(async () => (await app.discord.chats()).size === 0);

    expect(discord.reactions.slice(3)).toEqual(['+👀 dm-1/2', '-👀 dm-1/2', '+⚠️ dm-1/2']);
    expect((await app.dashboard()).chats?.[0]?.repliedThere).toBeUndefined();
  });

  test('two first DMs at once share one chat', async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'dm-1', content: 'What should I cook tonight?' });
    discord.say({ channelId: 'dm-1', content: 'Something quick.' });
    await waitForPosts(discord.sent, 2);

    expect((await app.dashboard()).chats).toHaveLength(1);
  });

  test('a reply waits while Discord reconnects, then goes out', async () => {
    const { app, discord } = await openDiscordApp();

    discord.say({ channelId: 'dm-1', content: 'What should I cook tonight?' });
    discord.connection(false);
    await replyWaiting(app);

    expect(discord.sent).toEqual([]);

    discord.connection(true);
    await waitForPosts(discord.sent, 1);
  });
});

describe('discord settings', () => {
  test('Settings saves the bot without ever returning its token, and removing it disconnects', async () => {
    const { app, discord } = await openDiscordApp({});

    expect((await app.dashboard()).discord).toBeUndefined();
    expect(DiscordUpdateSchema.safeParse({ token: 'nope' }).success).toBe(false);

    const saved = await app.discord.save({ token: TOKEN });

    expect(saved).toEqual({
      tokenSet: true,
      status: { connected: true, bot: 'Visor#0001', home: false },
      connection: { state: 'on', text: 'Connected as Visor#0001', account: 'Visor#0001' },
      facts: ['Answers only you', 'No home channel'],
    });
    expect(JSON.stringify(app.discord.settings())).not.toContain(TOKEN);
    expect(discord.tokens).toEqual([TOKEN]);

    await app.discord.save({ homeChannel: '200000000000000002' });

    expect(discord.tokens).toEqual([TOKEN, TOKEN]);
    expect(app.discord.settings().homeChannel).toBe('200000000000000002');

    expect(await app.discord.save({ removeToken: true })).toEqual({
      tokenSet: false,
      connection: { state: 'off', text: 'Not set up' },
      facts: [],
    });
    expect((await app.dashboard()).discord).toBeUndefined();
  });

  test('two quick saves leave one bot connected', async () => {
    const { app, discord } = await openDiscordApp();

    await Promise.all([app.discord.save({}), app.discord.save({})]);

    expect(discord.life.starts - discord.life.closes).toBe(1);
  });
});

describe('discord questions', () => {
  test('a question shows its options as buttons, and pressing one answers it', async () => {
    const { app, discord } = await openDiscordApp(
      { token: TOKEN },
      Array.from({ length: 10 }, () => dinnerQuestion),
    );

    discord.say({ channelId: 'dm-1', content: 'What should I cook tonight?' });
    await waitForPosts(discord.sent, 1);

    const [chat] = (await app.dashboard()).chats ?? [];

    const button = (index: number) =>
      expect.stringMatching(new RegExp(`^pi-answer:${chat?.key}:[0-9a-z]+:${index}$`));

    expect(discord.sent[0]).toEqual({
      channel: 'dm-1',
      text: '❓ **What kind of dinner?**\n1. Something vegetarian.: No meat tonight\n2. Anything quick.\n\nPick one, or reply with your own answer.',
      buttons: [
        { id: button(0), label: '1. Something vegetarian.' },
        { id: button(1), label: '2. Anything quick.' },
      ],
    });

    const first = discord.sent[0]?.buttons?.map((option) => option.id) ?? [];

    discord.say({ channelId: 'dm-1', content: 'Anything quick.' });
    await waitForPosts(discord.sent, 2);

    const second = discord.sent[1]?.buttons?.map((option) => option.id) ?? [];

    expect(second[0]).not.toBe(first[0]);

    discord.press({ channelId: 'dm-1', buttonId: String(second[0]), authorId: '2002' });
    discord.press({ channelId: 'dm-1', buttonId: String(first[0]) });
    await eventually(() => discord.settled.length === 2);

    expect(discord.settled).toEqual(['ignored', false]);
    expect(discord.sent).toHaveLength(2);

    discord.press({ channelId: 'dm-1', buttonId: String(second[0]) });
    await waitForPosts(discord.sent, 3);

    expect(discord.sent[2]).toEqual({ channel: 'dm-1', text: 'Lentil curry it is.' });
    expect(discord.settled).toEqual(['ignored', false, true]);

    discord.press({ channelId: 'dm-1', buttonId: String(second[1]) });
    await eventually(() => discord.settled.length === 4);

    expect(discord.settled).toEqual(['ignored', false, true, false]);
    expect(discord.sent).toHaveLength(3);
  });

  test("a question's buttons stay when its chat can't be read, so a later press still answers", async () => {
    const { app, discord } = await openDiscordApp(
      { token: TOKEN },
      Array.from({ length: 10 }, () => dinnerQuestion),
    );

    discord.say({ channelId: 'dm-1', content: 'What should I cook tonight?' });
    await waitForPosts(discord.sent, 1);

    const [chat] = (await app.dashboard()).chats ?? [];
    const button = { channelId: 'dm-1', buttonId: String(discord.sent[0]?.buttons?.[0]?.id) };

    const answers = chatInVm(
      app,
      chat?.key ?? '',
      new RequestError('unavailable', 'Its VM didn’t answer.'),
    );

    discord.press(button);
    await waitForPosts(discord.sent, 2);
    expect(discord.settled).toEqual(['ignored']);
    expect(discord.sent[1]?.text).toBe("Visor couldn't take that answer. Reply with it instead.");

    answers();
    discord.press(button);
    await waitForPosts(discord.sent, 3);
    expect(discord.settled).toEqual(['ignored', true]);
    expect(discord.sent[2]?.text).toBe('Lentil curry it is.');
  });

  test('a question too long for one message goes out in pieces, with the buttons last', async () => {
    const options = [1, 2, 3, 4, 5, 6].map((number) => ({
      label: `Plan ${number}.`,
      description: 'Steps. '.repeat(40),
    }));

    const { discord } = await openDiscordApp(undefined, [
      fauxAssistantMessage(fauxToolCall('ask', { question: 'Which plan? '.repeat(80), options }), {
        stopReason: 'toolUse',
      }),
      fauxAssistantMessage(''),
    ]);

    discord.say({ channelId: 'dm-1', content: 'Plan the move.' });

    await eventually(() => discord.sent.at(-1)?.buttons);

    expect(discord.sent.map((message) => message.buttons?.length)).toEqual([undefined, 6]);
    expect(discord.sent.every((message) => message.text.length <= 2000)).toBe(true);
  });
});
