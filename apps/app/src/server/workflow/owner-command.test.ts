import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { FauxResponseFactory, FauxResponseStep } from '@earendil-works/pi-ai/providers/faux';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { askableCommand, openCommand, runCommandInVm } from './owner-command';
import type { RunCommand } from './owner-command';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const COMMENT = 'jira issue comment add PROJ-1 "No code change needed."';

test('the owner can be asked about one plain jira command that changes Jira', () => {
  expect(askableCommand(COMMENT)).toEqual([
    'jira',
    'issue',
    'comment',
    'add',
    'PROJ-1',
    'No code change needed.',
  ]);
  expect(
    askableCommand(
      'jira issue create -tBug -s"Blank page" -b"The route\'s beforeLoad runs before Firebase\nhasn\'t restored the user."',
    ),
  ).toContain("-bThe route's beforeLoad runs before Firebase\nhasn't restored the user.");
  expect(
    askableCommand("jira issue comment add PROJ-1 'Uses `beforeLoad`, and $HOME stays'"),
  ).toContain('Uses `beforeLoad`, and $HOME stays');
  expect(askableCommand('jira issue create -tBug -s"Blank page" -b"Reload fixes it."')).toEqual([
    'jira',
    'issue',
    'create',
    '-tBug',
    '-sBlank page',
    '-bReload fixes it.',
  ]);

  for (const command of [
    'jira issue view PROJ-1',
    `${COMMENT} && jira issue move PROJ-1 Done`,
    `${COMMENT} | tee out.txt`,
    `${COMMENT} > out.txt`,
    'jira issue comment add PROJ-1 "$(cat notes.md)"',
    'jira issue comment add PROJ-1 "$NOTE"',
    'jira issue comment add PROJ-1 "Uses `beforeLoad`"',
    String.raw`jira issue comment add PROJ-1 $'two\nlines'`,
    'jira issue comment add PROJ-1 --template notes.md',
    'jira issue comment add PROJ-1 -T notes.md',
    'JIRA_API_TOKEN=x jira issue comment add PROJ-1 hi',
    '/tmp/jira issue comment add PROJ-1 hi',
    'gh pr merge 1',
  ]) {
    expect(() => askableCommand(command)).toThrow('Only one plain `jira` command');
  }
});

const open = async (responses: FauxResponseStep[], runCommand: RunCommand) => {
  const models = createFixtureModels();
  const directory = await mkdtemp(join(tmpdir(), 'visor-owner-command-'));
  const config = { ...loadConfig({}), database: join(directory, 'state.sqlite') };

  models.faux.setResponses(responses);

  const app = await openFixtureApplication({ config, modelOptions: models.options, runCommand });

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

test('Visor runs an allowed command once and tells the agent what it printed', async () => {
  const runs: (readonly string[])[] = [];
  const heard: string[] = [];

  const { app, key } = await open(
    [askToComment(), lastInput(heard), lastInput(heard)],
    async (words) => {
      runs.push(words);

      return { code: 0, output: '✓ Comment added to issue "PROJ-1"' };
    },
  );

  await app.conversations.message(key, 'Allow', 'followUp', 'answer-allow-0001');
  await settleChat(app, key);
  await app.conversations.message(key, 'Allow', 'followUp', 'answer-allow-0002');
  await settleChat(app, key);

  expect(runs).toEqual([askableCommand(COMMENT)]);
  expect(heard[0]).toContain('Visor ran it once. It exited 0');
  expect(heard[0]).toContain('Comment added to issue');
  expect(heard[1]).not.toContain('Visor ran it');
});

test('a plain question asked after a command leaves nothing for its Allow to run', async () => {
  const runs: (readonly string[])[] = [];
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
    async (words) => {
      runs.push(words);

      return { code: 0, output: '' };
    },
  );

  await app.conversations.message(key, 'Allow', 'followUp', 'answer-plain-0001');
  await settleChat(app, key);

  expect(runs).toEqual([]);
  expect(heard[0]).not.toContain('Visor');
});

test("an Allow picked from replies the agent offered after asking doesn't run the command", async () => {
  const runs: (readonly string[])[] = [];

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
    async (words) => {
      runs.push(words);

      return { code: 0, output: '' };
    },
  );

  await app.conversations.message(key, 'Allow', 'followUp', 'answer-reply-0001');
  await settleChat(app, key);

  expect(runs).toEqual([]);
});

test('a command the owner declines or answers in their own words never runs', async () => {
  const runs: (readonly string[])[] = [];
  const heard: string[] = [];

  const { app, key } = await open([askToComment(), lastInput(heard)], async (words) => {
    runs.push(words);

    return { code: 0, output: '' };
  });

  await app.conversations.message(
    key,
    'Allow it, but shorten it first',
    'followUp',
    'answer-own-0001',
  );
  await settleChat(app, key);

  expect(runs).toEqual([]);
  expect(heard[0]).toContain("Visor didn't run");
});

test('a system row after an asked command keeps the command open', () => {
  expect(
    openCommand([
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

  const run = runCommandInVm(
    {
      ticket: async (action, ask) => {
        asked.push({ action, ...ask });

        return { status: 'Done' } as never;
      },
    },
    async (words) => ({ code: 1, output: words.join(' ') }),
  );

  expect(await run(['jira', 'issue', 'move', 'PROJ-1', 'Done'], '/work')).toEqual({
    code: 0,
    output: 'PROJ-1 is now Done.',
  });
  expect(asked).toEqual([{ action: 'move', key: 'PROJ-1', issue: 'PROJ-1', to: 'Done' }]);

  for (const words of [
    ['jira', 'issue', 'move', 'PROJ-1', 'Done', '--comment=x'],
    ['jira', 'issue', 'comment', 'add', 'PROJ-1', 'Done'],
  ]) {
    expect((await run(words, '/work')).output).toBe(words.join(' '));
  }

  expect(asked).toHaveLength(1);
});
