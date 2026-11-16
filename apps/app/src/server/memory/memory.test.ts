import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import {
  AgentDoc,
  configure,
  type Extension,
  type ToolRegistration,
} from '@earendil-works/pi-durable';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';

import { createChatSearch } from '@/server/conversations/search';
import { MemoryDoc } from '@/server/memory/documents';
import { parseMemoryChange } from '@/server/memory/files';
import { giveProjectChatsMemory } from '@/server/memory/startup';
import type { Application } from '@/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { BoardDoc, ItemDoc } from '@/server/workflow/documents';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const waitUntil = async (done: () => Promise<boolean>) => {
  for (let tries = 0; tries < 200 && !(await done()); tries++) await Bun.sleep(50);
};

const settle = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);
};

type Reply = ReturnType<typeof fauxAssistantMessage>;

// Each chat asks to remember something, then answers once the tool reports back.
const rememberFig = (): Reply =>
  fauxAssistantMessage(
    fauxToolCall('memory', { action: 'add', file: 'user', entry: 'Their dog is named Fig.' }),
    { stopReason: 'toolUse' },
  );

// `respond` answers a chat by its first message.
const openMemoryApp = async (
  respond: (chat: string) => Reply = rememberFig,
  orchestrator = false,
) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-memory-'));
  const { options, faux } = createFixtureModels();
  const prompts: { chat: string; system: string }[] = [];
  const results: string[] = [];

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  faux.setResponses(
    Array.from({ length: 20 }, () => (transcript) => {
      const system = transcript.messages.filter((message) => message.role === 'system');
      const last = transcript.messages.at(-1);

      const chat = JSON.stringify(transcript.messages.find((message) => message.role === 'user'));

      prompts.push({ chat, system: JSON.stringify(system) });

      if (last?.role === 'toolResult') {
        results.push(JSON.stringify(last.content));

        return fauxAssistantMessage('Noted.');
      }

      return respond(chat);
    }),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
    orchestrator,
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, root, prompts, results };
};

test("chats without a project get the persona and the bot's memory, and project chats never do", async () => {
  const { app, root, prompts, results } = await openMemoryApp();

  await app.memory.save({ soul: 'You are PotatOS, dry and precise.', memory: '', user: '' });

  const first = await app.chats.createChat({ content: 'My dog is Fig.', mode: 'folder' }, OWNER);

  await settle(app, first.key);

  expect((await app.memory.read()).user).toBe('Their dog is named Fig.');
  expect(prompts[0]?.system).toContain('PotatOS');

  // Saving the persona leaves the facts the chat saved since.
  expect(await app.memory.save({ soul: 'You are PotatOS, dry and exact.' })).toMatchObject({
    soul: 'You are PotatOS, dry and exact.',
    user: 'Their dog is named Fig.',
  });
  expect(() => parseMemoryChange({})).toThrow('Provide');
  expect(() => parseMemoryChange({ soul: 1 })).toThrow('Provide');

  const second = await app.chats.createChat({ content: 'Hello again.', mode: 'folder' }, OWNER);

  await settle(app, second.key);

  const project = await app.chats.createChat(
    { content: 'Fix the build.', folder: root, mode: 'folder' },
    OWNER,
  );

  await settle(app, project.key);

  const promptFor = (content: string) =>
    prompts.find((prompt) => prompt.chat.includes(content))?.system ?? '';

  const [secondPrompt, projectPrompt] = [promptFor('Hello again.'), promptFor('Fix the build.')];

  expect(secondPrompt).toContain('Their dog is named Fig.');
  expect(projectPrompt).not.toContain('PotatOS');
  expect(projectPrompt).not.toContain('Their dog is named Fig.');
  // A project chat has the memory tool for its own project, never for the bot's files.
  expect(results.at(-1)).toContain('belong to chats without a project');
  expect((await app.memory.read()).user).toBe('Their dog is named Fig.');
});

const STALE = 'Tests run with test:old.';

// A project chat saves one entry, the review calls it outdated, and every other chat just answers.
const projectReplies = (chat: string) => {
  if (chat.includes('Memory review'))
    return fauxAssistantMessage(
      '```json\n[{"entry": 1, "verdict": "outdated", "reason": "No script is named test:old."}]\n```',
    );

  return chat.includes('Remember')
    ? fauxAssistantMessage(
        fauxToolCall('memory', { action: 'add', file: 'project', entry: STALE }),
        {
          stopReason: 'toolUse',
        },
      )
    : fauxAssistantMessage('Hello.');
};

// With Orchestrator on, the project's chats hear they can split, and the review, which only reads,
// never does.
const expectReviewNeverSplits = (prompts: readonly { chat: string; system: string }[]) => {
  const reviewing = prompts.filter((prompt) => prompt.chat.includes('Memory review of'));

  expect(reviewing.length).toBeGreaterThan(0);
  expect(reviewing.some((prompt) => prompt.system.includes('propose_split'))).toBe(false);
  expect(prompts.some((prompt) => prompt.system.includes('propose_split'))).toBe(true);
};

test('a project keeps its own memory, which a switch turns off and a review flags without changing', async () => {
  const { app, root, prompts } = await openMemoryApp(projectReplies, true);

  const ask = async (content: string, folder?: string) => {
    const chat = await app.chats.createChat(
      { content, mode: 'folder', ...(folder ? { folder } : {}) },
      OWNER,
    );

    await settle(app, chat.key);

    return prompts.find((prompt) => prompt.chat.includes(content))?.system ?? '';
  };

  const entries = async () =>
    (await app.memory.overview()).memories.find((memory) => memory.id === root)?.entries;

  await seedProjects(app, [root]);
  await ask('Remember the test command.', root);

  expect(await entries()).toEqual([{ text: STALE }]);
  expect(await ask('What do you know?', root)).toContain(STALE);
  expect(await ask('Hello from no project.')).not.toContain(STALE);

  // Off, the project's chats start without it, and the entry stays on disk.
  await app.memory.switch({ id: root, enabled: false });
  expect(await ask('Anything saved?', root)).not.toContain(STALE);
  expect(await entries()).toEqual([{ text: STALE }]);
  await app.memory.switch({ id: root, enabled: true });

  expect((await app.memory.review()).review.running).toBe(true);
  await waitUntil(async () => (await app.memory.overview()).review.runs.length > 0);

  const { review } = await app.memory.overview();
  const [flagged] = (await entries()) ?? [];

  expect(flagged).toMatchObject({
    text: STALE,
    verdict: 'outdated',
    reason: 'No script is named test:old.',
  });
  expect(review.runs[0]).toMatchObject({ outcome: 'reviewed', checked: 1, flagged: 1 });

  // The chat that checked it read the project in the sandbox and could change nothing.
  const key = review.runs[0]?.chats?.find((chat) => chat.memory === root)?.chat ?? '';
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  expect(id && (await app.harness.snapshot(ItemDoc, id, BACKGROUND_CONTEXT))?.item).toMatchObject({
    origin: 'memory',
    sourceRepo: root,
    sandboxed: true,
    readOnly: [root, `${root}.worktrees`],
  });

  expectReviewNeverSplits(prompts);

  // Chat search passes over it, so its reasons never land in another chat.
  const found = await createChatSearch(
    () => app.harness,
    () => app.root,
  )('hello review verdict', app.root.id, BACKGROUND_CONTEXT, 20);

  expect(found.length).toBeGreaterThan(0);
  expect(found.map((match) => match.key)).not.toContain(key);

  // The entry still loads, marked, and the review's own words never reach a prompt.
  const marked = await ask('What now?', root);

  expect(marked).toContain(`possibly outdated. Check before relying on it.) ${STALE}`);
  expect(marked).not.toContain('No script is named');

  expect((await app.memory.keep({ id: root, entry: STALE })).memories.at(-1)?.entries).toEqual([
    { ...flagged, kept: true },
  ]);

  // An edited entry starts over, with no verdict.
  await app.memory.changeEntry({ id: root, entry: STALE, text: 'Tests run with bun test.' });
  expect(await entries()).toEqual([{ text: 'Tests run with bun test.' }]);

  // Each change names one entry, so the others stay whatever was saved since the page was read.
  await app.memory.changeEntry({ id: root, text: 'Lint with oxlint.' });
  await app.memory.changeEntry({ id: root, entry: 'Tests run with bun test.' });
  expect(await entries()).toEqual([{ text: 'Lint with oxlint.' }]);
  await expect(app.memory.changeEntry({ id: root, entry: STALE })).rejects.toThrow(
    'That entry changed since this page read it.',
  );
  await expect(app.memory.changeEntry({ id: '/elsewhere', text: 'x' })).rejects.toThrow(
    'Choose one of your memories.',
  );
});

test('a project chat from before projects had memory is given it once', async () => {
  const { app, root } = await openMemoryApp(() => fauxAssistantMessage('Hello.'));
  const chat = await app.chats.createChat({ content: 'Hi.', folder: root, mode: 'folder' }, OWNER);
  const general = await app.chats.createChat({ content: 'Hi.', mode: 'folder' }, OWNER);

  await settle(app, chat.key);
  await settle(app, general.key);

  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const [id, other] = [board?.tickets[chat.key], board?.tickets[general.key]];

  if (!id || !other) throw new Error('Missing chats.');

  // As both were set up when the memory extension and its tool were the bot's alone.
  const old = {
    extensions: { remove: [{ name: 'durable.memory' } as Extension] },
    tools: {
      remove: [{ name: 'memory' } as ToolRegistration, { name: 'run_script' } as ToolRegistration],
    },
  };

  await app.root.commit(async (tx) => {
    await configure(tx, id, old);
    await configure(tx, other, old);
    delete (await tx.doc(MemoryDoc, app.root.id)).projectChats;
  }, BACKGROUND_CONTEXT);

  const work = { extensions: { remove: [] }, tools: { remove: [old.tools.remove[1]!] } };

  const agent = (conversation: typeof id) =>
    app.harness.snapshot(AgentDoc, conversation, BACKGROUND_CONTEXT);

  await giveProjectChatsMemory(app.harness, app.root, work);

  expect(await agent(id)).toMatchObject({
    extensions: { remove: [] },
    tools: { remove: ['run_script'] },
  });
  // A chat without a project keeps its own scope.
  expect(await agent(other)).toMatchObject({ extensions: { remove: ['durable.memory'] } });

  // Once done, a later start leaves every conversation as it is.
  await app.root.commit((tx) => configure(tx, id, old), BACKGROUND_CONTEXT);
  await giveProjectChatsMemory(app.harness, app.root, work);
  expect(await agent(id)).toMatchObject({ extensions: { remove: ['durable.memory'] } });
});
