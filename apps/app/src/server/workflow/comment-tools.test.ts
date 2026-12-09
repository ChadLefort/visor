import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { commentIdLine } from '@visor/shared/code/comment-ids';

import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { BoardDoc } from './documents';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
// oxlint-disable-next-line visor/comments -- limit set by the published docs
// The limit the code review docs promise.
const AGENT_COMMENTS = 30;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const review = (id: string) =>
  `## Code review\n\n### 1. \`src/app.ts:1\`\n${commentIdLine(id)}\n\nWhy?`;

type Call = Parameters<typeof fauxToolCall> | 'stop';

const openRepository = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-comments-'));

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src/app.ts'), 'const a = 1;\nconst b = 2;\nconst c = 3;\n');
  await writeFile(join(root, '.gitignore'), '.env\n');
  await writeFile(join(root, '.env'), 'SECRET=1\n');

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  return { root, config };
};

// A scripted agent makes these calls, one at a time, then stops; `said` collects what each returned.
const script = (calls: Call[]) => {
  const { options, faux } = createFixtureModels();
  const said: { tool: string; text: string; error: boolean }[] = [];

  const remember = (transcript: TranscriptContext) => {
    const last = transcript.messages.at(-1);

    if (last?.role !== 'toolResult') return;

    said.push({
      tool: last.toolName,
      text: last.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'),
      error: last.isError,
    });
  };

  faux.setResponses(
    [
      ...calls.map((call) =>
        call === 'stop'
          ? fauxAssistantMessage('Done.')
          : fauxAssistantMessage(fauxToolCall(...call), { stopReason: 'toolUse' }),
      ),
      fauxAssistantMessage('Done.'),
    ].map((response) => (transcript: TranscriptContext) => {
      remember(transcript);

      return response;
    }),
  );

  return { options, said };
};

const settle = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);

  return (await app.conversations.snapshot(key)).ticket;
};

const chatting = async (calls: Call[], content = 'Have a look.') => {
  const { root, config } = await openRepository();
  const { options, said } = script(calls);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());
  await seedProjects(app, [root]);

  const chat = await app.chats.createChat({ content, mode: 'folder', folder: root }, OWNER);

  return { app, root, chat, said, ticket: await settle(app, chat.key) };
};

test('the agent resolves a comment its message carried, and the same id stays one entry', async () => {
  const { ticket, said } = await chatting(
    [
      ['comment', { action: 'resolve', id: 'one', reason: 'renamed the constant' }],
      ['comment', { action: 'resolve', id: 'one' }],
    ],
    review('one'),
  );

  expect(said.map(({ error }) => error)).toEqual([false, false]);
  expect(said[1]?.text).toContain('already');
  expect(ticket.resolvedComments).toMatchObject([{ id: 'one', reason: 'renamed the constant' }]);
  // Which ids it knows stays on the server.
  expect(ticket).not.toHaveProperty('commentIds');
});

test('an unknown id is refused, and so is another conversation’s', async () => {
  const { root, config } = await openRepository();

  const { options, said } = script([
    'stop',
    ['comment', { action: 'resolve', id: 'made-up' }],
    ['comment', { action: 'reply', id: 'made-up', text: 'Hello' }],
    ['comment', { action: 'resolve', id: 'in-the-other-chat' }],
  ]);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());
  await seedProjects(app, [root]);

  const other = await app.chats.createChat(
    { content: review('in-the-other-chat'), mode: 'folder', folder: root },
    OWNER,
  );

  await settle(app, other.key);

  const chat = await app.chats.createChat(
    { content: 'Nothing to resolve here.', mode: 'folder', folder: root },
    OWNER,
  );

  const ticket = await settle(app, chat.key);

  expect(said.map(({ error }) => error)).toEqual([true, true, true]);
  expect(said[2]?.text).toContain('no comment in-the-other-chat');
  expect(ticket.resolvedComments).toBeUndefined();
  expect(ticket.commentReplies).toBeUndefined();
});

test('a comment lands on lines of a file Code lists, and nothing else gets through', async () => {
  const { ticket, said } = await chatting([
    [
      'comment',
      { action: 'create', path: 'src/app.ts', line: 2, endLine: 3, text: 'This looks off.' },
    ],
    ['comment', { action: 'create', path: '../outside.ts', line: 1, text: 'No' }],
    ['comment', { action: 'create', path: join('/etc', 'hosts'), line: 1, text: 'No' }],
    ['comment', { action: 'create', path: '.env', line: 1, text: 'No' }],
    ['comment', { action: 'create', path: 'src/missing.ts', line: 1, text: 'No' }],
    ['comment', { action: 'create', path: 'src/app.ts', line: 40, text: 'No' }],
    ['comment', { action: 'create', path: 'src/app.ts', line: 3, endLine: 2, text: 'No' }],
  ]);

  expect(said.map(({ error }) => error)).toEqual([false, true, true, true, true, true, true]);
  expect(said[3]?.text).toContain('Git ignores');
  expect(said[5]?.text).toContain('has 3 lines');
  expect(ticket.agentComments).toMatchObject([
    { path: 'src/app.ts', line: 2, endLine: 3, text: 'This looks off.' },
  ]);
});

test('each action needs its own fields and refuses another’s', async () => {
  const { ticket, said } = await chatting(
    [
      ['comment', { action: 'reply', id: 'one' }],
      ['comment', { action: 'create', path: 'src/app.ts', text: 'No line' }],
      ['comment', { action: 'resolve', id: 'one', path: 'src/app.ts' }],
      ['comment', { action: 'reply', id: 'one', text: 'Why?', reason: 'none' }],
    ],
    review('one'),
  );

  expect(said.every(({ error }) => error)).toBe(true);
  expect(said[0]?.text).toContain('reply needs `text`.');
  expect(said[1]?.text).toContain('create needs `line`.');
  expect(said[2]?.text).toContain("resolve doesn't take `path`.");
  expect(said[3]?.text).toContain("reply doesn't take `reason`.");
  expect(ticket.resolvedComments).toBeUndefined();
  expect(ticket.commentReplies).toBeUndefined();
  expect(ticket.agentComments).toBeUndefined();
});

test('too many comments are refused, so a looping agent can’t flood the file', async () => {
  const flood = Array.from({ length: AGENT_COMMENTS + 1 }, (_item, index): Call => [
    'comment',
    { action: 'create', path: 'src/app.ts', line: 1, text: `Number ${index}` },
  ]);

  const { ticket, said } = await chatting(flood);

  expect(said.at(-1)).toMatchObject({ error: true });
  expect(said.at(-1)?.text).toContain('the limit');
  expect(ticket.agentComments).toHaveLength(AGENT_COMMENTS);
});

test('a read-only stage lets comments through and still turns down an edit', async () => {
  const { root, config } = await openRepository();

  const { options, said } = script([
    ['comment', { action: 'create', path: 'src/app.ts', line: 1, text: 'Worth a look.' }],
    ['write', { path: join(root, 'src/app.ts'), content: 'too early' }],
  ]);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());
  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Ticket', description: 'Fix it.' });

  const ticket = await settle(app, 'PROJ-1');

  expect(ticket.stage).toBe('research');
  expect(said.map(({ tool, error }) => [tool, error])).toEqual([
    ['comment', false],
    ['write', true],
  ]);
  expect(said[1]?.text).toContain('read-only');
  expect(ticket.agentComments).toHaveLength(1);
  expect(await Bun.file(join(root, 'src/app.ts')).text()).toContain('const a = 1;');
});

test('a sandboxed conversation can’t name a file its sandbox hides', async () => {
  const { root, config } = await openRepository();

  const { options, said } = script([
    ['comment', { action: 'create', path: 'src/app.ts', line: 1, text: 'No' }],
  ]);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());
  await seedProjects(app, [root]);

  // The repository holds the app's own database here, so the sandbox hides all of it.
  const chat = await app.chats.createChat(
    { content: 'Hello.', mode: 'folder', folder: root },
    OWNER,
    undefined,
    { sandboxed: true },
  );

  const ticket = await settle(app, chat.key);

  expect(said[0]).toMatchObject({ error: true });
  expect(said[0]?.text).toContain('Git ignores');
  expect(ticket.agentComments).toBeUndefined();
});

test('a chat without a project has no comment tools', async () => {
  const { config } = await openRepository();

  const { options, said } = script([
    ['comment', { action: 'create', path: 'a.ts', line: 1, text: 'No' }],
  ]);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());

  const chat = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, OWNER);
  const ticket = await settle(app, chat.key);

  expect(said[0]?.error).toBe(true);
  expect(ticket.agentComments).toBeUndefined();
});

test('what’s resolved and left survives a restart, and the owner can then clear it', async () => {
  const { root, config } = await openRepository();

  const { options } = script([
    ['comment', { action: 'resolve', id: 'one', reason: 'done' }],
    ['comment', { action: 'create', path: 'src/app.ts', line: 1, text: 'And this.' }],
    ['comment', { action: 'reply', id: 'one', text: 'Also this.' }],
  ]);

  // No storage given is the real SQLite database, which is what's still there after a restart.
  const first = await openFixtureApplication({ config, modelOptions: options });

  await seedProjects(first, [root]);

  const chat = await first.chats.createChat(
    { content: review('one'), mode: 'folder', folder: root },
    OWNER,
  );

  await settle(first, chat.key);
  await first.close();

  const app = await openFixtureApplication({ config, modelOptions: options });

  cleanup.push(() => app.close());

  const { ticket } = await app.conversations.snapshot(chat.key);
  const id = ticket.agentComments?.[0]?.id ?? '';

  expect(ticket.resolvedComments).toMatchObject([{ id: 'one', reason: 'done' }]);
  expect(ticket.commentReplies).toMatchObject([{ to: 'one', text: 'Also this.' }]);
  expect(ticket.agentComments).toMatchObject([{ path: 'src/app.ts', text: 'And this.' }]);

  const resolved = await app.conversations.codeComment(chat.key, { action: 'resolve', id });

  expect(resolved.resolvedComments?.map((entry) => entry.id)).toEqual(['one', id]);

  const dismissed = await app.conversations.codeComment(chat.key, { action: 'dismiss', id });

  expect(dismissed.agentComments).toEqual([]);
  expect((await app.dashboard()).chats?.[0]?.resolvedComments).toMatchObject([{ id: 'one' }]);
});
