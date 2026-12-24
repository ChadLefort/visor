import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LiveDoc } from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

import { parseNewChat } from '~/server/chats/actions';
import { seedProjects, settleChat } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { openCountedApplication, seedChats } from '~/server/work-count.fixture';

import { claudeCodeModels, installFakeClaude } from './claude-code.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const openChat = async () => {
  const claude = await installFakeClaude();

  cleanups.push(claude.close);

  const counted = await openCountedApplication({
    config: loadConfig(),
    modelOptions: claudeCodeModels,
  });

  cleanups.push(counted.close);

  const [key = ''] = await seedChats(counted, 1);

  const send = async (content: string) => {
    await claude.forget();

    const { result, work } = await counted.work(async () => {
      const answered = await counted.request('POST', `/api/tickets/${key}/messages`, {
        content,
        requestId: crypto.randomUUID(),
      });

      await settleChat(counted.app, key);

      return answered;
    });

    return { ...result, spawned: work.spawned };
  };

  return { claude, counted, key, send };
};

const TimedAnswerSchema = z.object({
  role: z.literal('assistant'),
  diagnostics: z.array(z.object({ type: z.string(), details: z.unknown() })),
});

const TimingsSchema = z.object({
  timings: z.object({
    process: z.number(),
    replayed: z.number(),
    replayedMessages: z.number(),
    done: z.number(),
  }),
});

test('each answer keeps how long it waited for Claude Code, and how much was replayed', async () => {
  const { counted, key, send } = await openChat();

  await send('Look in 1 rounds.');

  const id = await counted.app.conversations.conversationId(key);
  const conversation = await counted.app.harness.conversation(id, BACKGROUND_CONTEXT);
  const { messages } = await conversation!.context(BACKGROUND_CONTEXT);

  const timings = messages.flatMap((message) => {
    const answer = TimedAnswerSchema.safeParse(message).data;
    const relay = answer?.diagnostics.find(({ type }) => type === 'claude-code.turn-relay');

    return relay ? [TimingsSchema.parse(relay.details).timings] : [];
  });

  // The first two come from one process; the tool call throws it away, so the last one replays.
  expect(timings.map(({ replayedMessages }) => replayedMessages)).toEqual([0, 0, 2]);

  for (const { process, replayed, done } of timings) {
    expect(process).toBeLessThanOrEqual(replayed);
    expect(replayed).toBeLessThanOrEqual(done);
  }
});

const LOGGED_OUT =
  'Claude Code is installed but not logged in. Run `claude auth login` and try again.';

test('nothing a send or a tool call does waits for the sign-in once it is known', async () => {
  const { claude, send } = await openChat();

  await send('Look in 3 rounds.');
  expect(await claude.count('auth')).toBe(0);

  // A minute later one look runs beside the send, however many places ask.
  setSystemTime(new Date(Date.now() + 61_000));
  await send('Look in 3 rounds.');
  expect(await claude.count('auth')).toBe(1);
});

test('after a sign-out the next message says so, and one after signing in again works at once', async () => {
  const { claude, counted, key, send } = await openChat();

  const failure = async () => {
    const id = await counted.app.conversations.conversationId(key);

    return (await counted.app.harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT))?.runFailure
      ?.detail;
  };

  await claude.signIn(false);
  await send('What about the next chamber?');
  expect(await failure()).toBe(LOGGED_OUT);

  expect((await send('And the one after?')).status).toBe(503);

  await claude.signIn(true);
  expect((await send('And now?')).status).toBe(202);
  expect(await failure()).toBeUndefined();
});

test('a tool call in a project chat starts nothing but Claude Code again', async () => {
  const { counted } = await openChat();
  const repository = await mkdtemp(join(tmpdir(), 'visor-turn-'));

  cleanups.push(() => rm(repository, { recursive: true, force: true }));
  Bun.spawnSync(['git', 'init', '-q', repository]);
  await seedProjects(counted.app, [repository]);

  const spawnedBy = async (rounds: number) => {
    const { work } = await counted.work(async () => {
      const { key } = await counted.app.chats.createChat(
        parseNewChat({ content: `Look in ${rounds} rounds.`, mode: 'folder', folder: repository }),
      );

      await settleChat(counted.app, key);
    });

    return Object.fromEntries(
      Object.entries(Object.groupBy(work.spawned, (program) => program)).map(([name, all]) => [
        name,
        all?.length,
      ]),
    );
  };

  expect(await spawnedBy(1)).toEqual({ git: 1, claude: 2 });
  expect(await spawnedBy(4)).toEqual({ git: 1, claude: 5 });
});
