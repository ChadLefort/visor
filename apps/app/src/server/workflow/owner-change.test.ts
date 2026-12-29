import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { FauxResponseFactory, FauxResponseStep } from '@earendil-works/pi-ai/providers/faux';

import type { JiraChange } from '~/server/jira/changes';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { answerAside, makeChangeInVm, openChange } from './owner-change';
import type { MakeChange } from './owner-change';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const COMMENT = 'Comment on PROJ-1: No code change needed.';
const MADE = { kind: 'comment', key: 'PROJ-1', body: 'No code change needed.' } as const;

const open = async (responses: FauxResponseStep[], makeChange: MakeChange) => {
  const models = createFixtureModels();
  const directory = await mkdtemp(join(tmpdir(), 'visor-owner-command-'));
  const config = { ...loadConfig({}), database: join(directory, 'state.sqlite') };

  models.faux.setResponses(responses);

  const app = await openFixtureApplication({ config, modelOptions: models.options, makeChange });

  cleanup.push(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const { key } = await app.chats.createChat(
    { content: 'Close it out.', mode: 'folder' },
    FIXTURE_OWNER,
  );

  await settleChat(app, key);

  return { app, key };
};

const askToComment = () =>
  fauxAssistantMessage(
    [fauxToolCall('ask', { question: 'Post this comment on PROJ-1?', command: COMMENT })],
    { stopReason: 'toolUse' },
  );

const lastInput =
  (heard: string[]): FauxResponseFactory =>
  (context) => {
    heard.push(JSON.stringify(context.messages.at(-1)?.content));

    return fauxAssistantMessage('Noted.');
  };

test('Visor makes an allowed change once and tells the agent how it went', async () => {
  const made: JiraChange[] = [];
  const heard: string[] = [];

  const { app, key } = await open(
    [askToComment(), lastInput(heard), lastInput(heard)],
    async (change) => {
      made.push(change);

      return 'The comment is on PROJ-1.';
    },
  );

  await app.conversations.message(key, 'Allow', 'followUp', 'answer-allow-0001');
  await settleChat(app, key);
  await app.conversations.message(key, 'Allow', 'followUp', 'answer-allow-0002');
  await settleChat(app, key);

  expect(made).toEqual([MADE]);
  expect(heard[0]).toContain('Visor did it once');
  expect(heard[0]).toContain('The comment is on PROJ-1.');
  expect(heard[1]).not.toContain('Visor did it');
});

test('a plain question asked after a change leaves nothing for its Allow to make', async () => {
  const made: JiraChange[] = [];
  const heard: string[] = [];

  const { app, key } = await open(
    [
      fauxAssistantMessage(
        [
          fauxToolCall('ask', { question: 'Post it?', command: COMMENT }),
          fauxToolCall('ask', {
            question: 'Ready?',
            options: [{ label: 'Allow' }, { label: 'Not yet' }],
          }),
        ],
        { stopReason: 'toolUse' },
      ),
      lastInput(heard),
    ],
    async (change) => {
      made.push(change);

      return 'The comment is on PROJ-1.';
    },
  );

  await app.conversations.message(key, 'Allow', 'followUp', 'answer-plain-0001');
  await settleChat(app, key);

  expect(made).toEqual([]);
  expect(heard[0]).not.toContain('Visor');
});

test("an Allow picked from replies the agent offered after asking doesn't make the change", async () => {
  const made: JiraChange[] = [];

  const { app, key } = await open(
    [
      fauxAssistantMessage(
        [
          fauxToolCall('ask', { question: 'Post it?', command: COMMENT }),
          fauxToolCall('ask', { waiting: false, options: [{ label: 'Allow' }, { label: 'Wait' }] }),
        ],
        { stopReason: 'toolUse' },
      ),
      fauxAssistantMessage('Noted.'),
    ],
    async (change) => {
      made.push(change);

      return 'The comment is on PROJ-1.';
    },
  );

  await app.conversations.message(key, 'Allow', 'followUp', 'answer-reply-0001');
  await settleChat(app, key);

  expect(made).toEqual([]);
});

test('a change the owner declines or answers in their own words is never made', async () => {
  const made: JiraChange[] = [];
  const heard: string[] = [];

  const { app, key } = await open([askToComment(), lastInput(heard)], async (change) => {
    made.push(change);

    return 'The comment is on PROJ-1.';
  });

  await app.conversations.message(
    key,
    'Allow it, but shorten it first',
    'followUp',
    'answer-own-0001',
  );
  await settleChat(app, key);

  expect(made).toEqual([]);
  expect(heard[0]).toContain("Visor didn't do this");
});

test('a system row after an asked change keeps the change open', () => {
  expect(
    openChange([
      {
        id: '1:0',
        role: 'tool',
        text: '',
        toolName: 'ask',
        toolCallId: 'call-1',
        toolPhase: 'call',
        toolArguments: JSON.stringify({ question: 'Post it?', command: COMMENT }),
      },
      {
        id: '2:compacted',
        role: 'system',
        text: 'Conversation compacted',
      },
    ]),
  ).toBe(COMMENT);
});

test('in a VM, moving a ticket is asked of the owner’s computer, and nothing else is', async () => {
  const asked: unknown[] = [];

  const make = makeChangeInVm({
    ticket: async (action, ask) => {
      asked.push({ action, ...ask });

      return { status: 'Done' } as never;
    },
  });

  expect(await make({ kind: 'move', key: 'PROJ-1', to: 'Done' })).toBe('PROJ-1 is now Done.');
  await expect(make(MADE)).rejects.toThrow('only moves its own ticket');
  expect(asked).toEqual([{ action: 'move', key: 'PROJ-1', issue: 'PROJ-1', to: 'Done' }]);
});

test('a change Jira refuses is told to the agent, and so is one Visor can’t read', async () => {
  const refuse = async () => {
    throw new Error('Jira said no: Not assignable.');
  };

  expect(await answerAside('Assign PROJ-1 to me', true, refuse)).toContain('Jira said no');
  expect(await answerAside('jira issue move PROJ-1 Done', true, refuse)).toContain(
    'Move KEY to STATUS',
  );
});
