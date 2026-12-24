import { realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { timingsLine } from '@visor/shared/build/bench-timings';
import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import { guardIsolation } from '@visor/testing/isolation/isolation';

import { within } from '~/server/cache/promises';
import { createEvents } from '~/server/dashboard/events';
import {
  CLAUDE_CODE_MODEL,
  claudeCodeModels,
  installFakeClaude,
} from '~/server/models/claude-code/claude-code.fixture';
import { settleChat } from '~/server/runtime/application.fixture';
import { resolveDatabase } from '~/server/runtime/config';
import { defaultSettings } from '~/server/settings/settings';
import { openCountedApplication, seedChats } from '~/server/work-count.fixture';
import type { CountedApplication } from '~/server/work-count.fixture';

import { percentile } from './metrics';

if (!realpathSync(process.env.HOME ?? '/').startsWith(realpathSync(tmpdir()))) {
  throw new Error('The turn backend runs only in the throwaway home the bench gives it.');
}

guardIsolation();

const SAMPLES = 7;

const clock = () => performance.timeOrigin + performance.now();

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const seedRounds = async ({ app }: CountedApplication, key: string, rounds: number) => {
  const id = await app.conversations.conversationId(key);

  await app.harness.commit(async (tx) => {
    for (let round = 0; round < rounds; round += 1) {
      const callId = `seeded-${round}`;

      await tx.appendEntry(id, {
        kind: 'fixture.round',
        model: [
          {
            role: 'assistant',
            content: [
              { type: 'toolCall', id: callId, name: 'read', arguments: { path: 'chamber.txt' } },
            ],
            api: 'claude-code-stream-json',
            provider: 'claude-code',
            model: CLAUDE_CODE_MODEL,
            usage,
            stopReason: 'toolUse',
            timestamp: round,
          },
          {
            role: 'toolResult',
            toolCallId: callId,
            toolName: 'read',
            content: [{ type: 'text', text: `chamber ${round}: open. `.repeat(100) }],
            isError: false,
            timestamp: round,
          },
        ],
      });
    }
  }, BACKGROUND_CONTEXT);
};

const directory = await mkdtemp(join(tmpdir(), 'visor-bench-turn-profile-'));

// oxlint-disable-next-line visor/comments -- 100 to 200 ms is what the installed Claude Code took, signed out
const claude = await installFakeClaude({ statusMs: 120, answerMs: 400 });

const counted = await openCountedApplication({
  config: {
    ...defaultSettings(),
    skillsRoot: join(directory, 'skills'),
    agentsRoot: join(directory, 'agents'),
    database: resolveDatabase(join(directory, 'profile', PROFILE_DATABASE)),
  },
  storage: await openNodeSqliteStorage(join(directory, 'durable.sqlite')),
  modelOptions: claudeCodeModels,
});

const send = async (key: string, content: string) => {
  await claude.forget();

  const sentAt = clock();

  const answered = await counted.request('POST', `/api/tickets/${key}/messages`, {
    content,
    requestId: crypto.randomUUID(),
  });

  if (answered.status >= 300)
    throw new Error(`A send answered ${answered.status}: ${answered.text}`);

  await settleChat(counted.app, key);

  const at = async (kind: 'query' | 'word' | 'answered', nth = 0) => {
    const step = (await claude.steps()).filter((each) => each.kind === kind)[nth];

    if (step?.at === undefined) throw new Error(`Claude Code never got to ${kind} ${nth}.`);

    return step.at;
  };

  return { sentAt, at };
};

const median = async (sample: () => Promise<number>) => {
  const samples: number[] = [];

  for (let index = 0; index < SAMPLES; index += 1) samples.push(await sample());

  return percentile(samples, 0.5);
};

const toModel = async (key: string) => {
  const { sentAt, at } = await send(key, 'What about the next chamber?');

  return (await at('query')) - sentAt;
};

const toolCall = async (key: string) => {
  const { at } = await send(key, 'Look in 1 rounds.');

  return (await at('query', 1)) - (await at('answered'));
};

// A chat open in a client from before the message until its first word shows there.
const firstWord = async (key: string) => {
  const leave = new AbortController();

  const events = createEvents({
    app: counted.app,
    streams: new Set(),
    reads: new Set(),
    authenticated: async () => true,
    finish: () => undefined,
  });

  const word = `Chamber ${crypto.randomUUID()}`;

  const { body } = events.snapshot(
    new Request('http://localhost/events', { signal: leave.signal }),
    key,
    await counted.app.conversations.conversationId(key),
  );

  const shown = (async () => {
    const decoder = new TextDecoder();

    for await (const chunk of body ?? []) {
      if (decoder.decode(chunk).includes(`["partial",0,"${word}`)) return clock();
    }

    return undefined;
  })();

  try {
    const { at } = await send(key, `Say "${word}"`);

    const shownAt = await within(shown, 5000, undefined);

    if (shownAt === undefined) throw new Error('The first word never reached the client.');

    return shownAt - (await at('word'));
  } finally {
    leave.abort();
  }
};

try {
  const [chat = '', short = '', long = ''] = await seedChats(counted, 3);

  await seedRounds(counted, short, 10);
  await seedRounds(counted, long, 300);

  const now = Date.now;
  let ahead = 0;

  Date.now = () => now() + ahead;

  const timings = {
    'send to model request': await median(() => toModel(chat)),
    'send to model request (after a quiet minute)': await median(() => {
      ahead += 61_000;

      return toModel(chat);
    }),
    'tool call overhead (10 earlier rounds)': await median(() => toolCall(short)),
    'tool call overhead (300 earlier rounds)': await median(() => toolCall(long)),
    'first word to client': await median(() => firstWord(chat)),
  };

  console.log(
    timingsLine(
      'turn',
      Object.entries(timings).map(([name, ms]) => ({ name, ms })),
    ),
  );
} finally {
  await counted.close();
  await claude.close();
  await rm(directory, { recursive: true, force: true });
}

// Timers the application left behind don't hold the bench.
process.exit(0);
