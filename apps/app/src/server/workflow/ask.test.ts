import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import {
  fauxAssistantMessage,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';

import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { BoardDoc } from './documents';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const REPLIES = ['Keep it small', 'Refactor the module'];
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const offered = (replies: string[]) => replies.map((label) => ({ label }));

const suggest = (replies: string[]) =>
  fauxAssistantMessage(
    [
      fauxText('I can keep the fix small or refactor the module.'),
      fauxToolCall('ask', { waiting: false, question: 'Which way?', options: offered(replies) }),
    ],
    { stopReason: 'toolUse' },
  );

const openApp = async (respond: (transcript: TranscriptContext) => ReturnType<typeof suggest>) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-suggest-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const { options, faux } = createFixtureModels();
  const storage = new MemoryStorage();

  faux.setResponses(Array.from({ length: 12 }, () => respond));

  const app = await openFixtureApplication({ config, storage, modelOptions: options });

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  return {
    app,
    storage,
    reopen: () => openFixtureApplication({ config, storage, modelOptions: options }),
  };
};

const settledChat = async (app: Application) => {
  const { key } = await app.chats.createChat({ content: 'Which way?', mode: 'folder' }, OWNER);
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  if (!id) throw new Error('Missing the chat.');

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);

  return key;
};

const suggestions = async (app: Application, key: string, phase: 'call' | 'result' = 'call') =>
  (await app.conversations.snapshot(key)).messages.filter(
    (message) => message.toolName === 'ask' && message.toolPhase === phase,
  );

test('suggested replies end the turn and stay in the transcript after a restart', async () => {
  const requests: TranscriptContext[] = [];

  const { app, storage, reopen } = await openApp((transcript) => {
    requests.push(transcript);

    return suggest(REPLIES);
  });

  const key = await settledChat(app);

  expect(requests).toHaveLength(1);
  expect(
    JSON.stringify(requests[0]?.messages.filter((message) => message.role === 'system')),
  ).toContain('call `ask` with `waiting: false`, the likely answers');

  const [call] = await suggestions(app, key);

  expect(JSON.parse(call?.toolArguments ?? '{}')).toEqual({
    waiting: false,
    question: 'Which way?',
    options: offered(REPLIES),
  });
  expect((await app.conversations.snapshot(key)).ticket.status).not.toBe('running');

  const keepStorage = spyOn(storage, 'close').mockResolvedValue(undefined);

  await app.close();
  keepStorage.mockRestore();

  const reopened = await reopen();

  cleanup.push(() => reopened.close());

  expect((await suggestions(reopened, key)).map((message) => message.toolArguments)).toEqual([
    call?.toolArguments,
  ]);
});

test('repeated replies are refused and the agent carries on', async () => {
  const results: string[] = [];

  const { app } = await openApp((transcript) => {
    const last = transcript.messages.at(-1);

    if (last?.role !== 'toolResult') return suggest(['Keep it small', ' keep it small ']);

    results.push(JSON.stringify(last.content));

    return fauxAssistantMessage('Should I keep it small?');
  });

  cleanup.push(() => app.close());

  const key = await settledChat(app);
  const [result] = await suggestions(app, key, 'result');

  expect(results).toEqual([expect.stringContaining('Give each reply different words.')]);
  expect(result?.error).toBe(true);
});

// As the live model did: the answer to the owner went in thinking, which nobody sees.
const unwritten = () =>
  fauxAssistantMessage(
    [
      fauxThinking('You can keep the fix small or refactor the module.'),
      fauxText('  '),
      fauxToolCall('ask', { waiting: false, question: 'Which way?', options: offered(REPLIES) }),
    ],
    { stopReason: 'toolUse' },
  );

const refusals = async (app: Application, key: string) =>
  (await suggestions(app, key, 'result')).map((result) => result.error ?? false);

test('replies without a written answer are kept while the model writes its answer', async () => {
  const requests: TranscriptContext[] = [];

  const { app } = await openApp((transcript) => {
    requests.push(transcript);

    return requests.length === 1 ? unwritten() : fauxAssistantMessage('Keep it small.');
  });

  cleanup.push(() => app.close());

  const key = await settledChat(app);
  const kept = JSON.stringify(requests[1]?.messages.at(-1));
  const { messages, ticket } = await app.conversations.snapshot(key);
  const [call] = await suggestions(app, key);

  expect(requests).toHaveLength(2);
  expect(kept).toContain('write your full answer now as ordinary message text');
  expect(kept).toContain('without calling ask again');
  expect(await refusals(app, key)).toEqual([false]);
  expect(JSON.parse(call?.toolArguments ?? '{}')).toEqual({
    waiting: false,
    question: 'Which way?',
    options: offered(REPLIES),
  });
  expect(messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Keep it small.' });
  expect(ticket.status).not.toBe('running');
});

test('a second call without an answer ends the turn on its replies, until the next message', async () => {
  let requests = 0;

  const { app } = await openApp(() => {
    requests++;

    return unwritten();
  });

  cleanup.push(() => app.close());

  const key = await settledChat(app);

  expect(requests).toBe(2);
  expect(await refusals(app, key)).toEqual([false, false]);
  expect((await app.conversations.snapshot(key)).ticket.status).not.toBe('running');

  await app.conversations.message(key, 'Which one?', 'followUp', crypto.randomUUID());
  await settleChat(app, key);

  expect(requests).toBe(4);
  expect(await refusals(app, key)).toEqual([false, false, false, false]);
});

test('a subagent is made without ask, as it answers its primary rather than the owner', async () => {
  const seen: string[] = [];
  const assignment = 'Review the change.';

  const { app } = await openApp((transcript) => {
    const first = JSON.stringify(transcript.messages.find((message) => message.role === 'user'));
    const last = transcript.messages.at(-1);

    if (first.includes(assignment)) {
      if (last?.role !== 'toolResult') return unwritten();

      seen.push(JSON.stringify(last.content));

      return fauxAssistantMessage('Reviewed.');
    }

    return last?.role === 'toolResult'
      ? fauxAssistantMessage('Done.')
      : fauxAssistantMessage(
          fauxToolCall('hand_off', {
            action: 'subagent',
            role: 'reviewer',
            prompt: assignment,
            background: false,
          }),
          {
            stopReason: 'toolUse',
          },
        );
  });

  cleanup.push(() => app.close());

  await settledChat(app);

  expect(seen).toEqual([expect.stringContaining('Tool ask is not available')]);
});

test.each([
  [
    { waiting: false, options: offered(REPLIES), command: 'jira issue view PROJ-1' },
    'Only a waiting ask passes a command.',
  ],
  [
    {
      waiting: false,
      options: [
        { label: 'Yes', description: 'Go on.' },
        { label: 'No', description: 'Stop.' },
      ],
    },
    'without descriptions',
  ],
  [{ waiting: false, options: offered(['A', 'B', 'C', 'D', 'E']) }, 'Offer 2 to 4 replies'],
  [{ options: offered(REPLIES) }, 'Give the question you wait on.'],
  [
    { question: 'Which way?', options: offered(REPLIES), command: 'jira issue view PROJ-1' },
    'Leave out options',
  ],
])('refuses an ask that mixes its modes: %p', async (input, refusal) => {
  const results: string[] = [];

  const { app } = await openApp((transcript) => {
    const last = transcript.messages.at(-1);

    if (last?.role !== 'toolResult') {
      return fauxAssistantMessage([fauxText('Which way?'), fauxToolCall('ask', input)], {
        stopReason: 'toolUse',
      });
    }

    results.push(JSON.stringify(last.content));

    return fauxAssistantMessage('Which way?');
  });

  cleanup.push(() => app.close());

  await settledChat(app);

  expect(results).toEqual([expect.stringContaining(refusal)]);
});
