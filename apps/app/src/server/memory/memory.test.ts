import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { eventually } from '@visor/testing/eventually.fixture';

import { createChatFinder, createChatSearch } from '~/server/conversations/search';
import { MemoryDoc } from '~/server/memory/documents';
import { parseMemoryChange } from '~/server/memory/files';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const settle = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);
};

type Reply = ReturnType<typeof fauxAssistantMessage>;

const rememberFig = (): Reply =>
  fauxAssistantMessage(
    fauxToolCall('memory', { action: 'add', file: 'user', entry: 'Their dog is named Fig.' }),
    { stopReason: 'toolUse' },
  );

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
  expect(results.at(-1)).toContain('belong to chats without a project');
  expect((await app.memory.read()).user).toBe('Their dog is named Fig.');
});

const STALE = 'Tests run with test:old.';

const projectReplies = (chat: string) => {
  if (chat.includes('Memory review')) {
    return fauxAssistantMessage(
      '```json\n[{"entry": 1, "verdict": "outdated", "reason": "No script is named test:old."}]\n```',
    );
  }

  return chat.includes('Remember')
    ? fauxAssistantMessage(
        fauxToolCall('memory', { action: 'add', file: 'project', entry: STALE }),
        {
          stopReason: 'toolUse',
        },
      )
    : fauxAssistantMessage('Hello.');
};

const expectReviewNeverSplits = (prompts: readonly { chat: string; system: string }[]) => {
  const reviewing = prompts.filter((prompt) => prompt.chat.includes('Memory review of'));

  expect(reviewing.length).toBeGreaterThan(0);
  expect(reviewing.some((prompt) => prompt.system.includes('`run` with `start`'))).toBe(false);
  expect(prompts.some((prompt) => prompt.system.includes('`run` with `start`'))).toBe(true);
};

test('a project keeps its own memory, which a switch turns off and a review flags without changing', async () => {
  const { app, root, prompts } = await openMemoryApp(projectReplies, true);

  const ask = async (content: string, directory?: string) => {
    const chat = await app.chats.createChat(
      { content, mode: 'folder', ...(directory ? { folder: directory } : {}) },
      OWNER,
    );

    await settle(app, chat.key);

    return prompts.find((prompt) => prompt.chat.includes(content))?.system ?? '';
  };

  const entries = async () =>
    (await app.memory.overview()).memories.find((memory) => memory.id === root)?.entries;

  await seedProjects(app, [root]);
  await ask('Remember the test command.', root);

  expect(await entries()).toEqual([{ text: STALE, flagged: false }]);
  expect(await ask('What do you know?', root)).toContain(STALE);
  expect(await ask('Hello from no project.')).not.toContain(STALE);

  await app.memory.switch({ id: root, enabled: false });
  expect(await ask('Anything saved?', root)).not.toContain(STALE);
  expect(await entries()).toEqual([{ text: STALE, flagged: false }]);
  await app.memory.switch({ id: root, enabled: true });

  expect((await app.memory.review()).review).toMatchObject({ running: true, recheckMs: 3000 });
  await eventually(async () => (await app.memory.overview()).review.runs.length > 0);

  const { review } = await app.memory.overview();
  const [flagged] = (await entries()) ?? [];

  expect(flagged).toMatchObject({
    text: STALE,
    verdict: 'outdated',
    reason: 'No script is named test:old.',
    flagged: true,
  });
  expect(review.runs[0]).toMatchObject({ outcome: 'reviewed', checked: 1, flagged: 1 });
  expect(review.status[0]).toMatch(/^Last review .+\. 1 entry checked, 1 flagged\.$/);

  const key = review.runs[0]?.chats?.find((chat) => chat.memory === root)?.chat ?? '';
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  expect(id && (await app.harness.snapshot(ItemDoc, id, BACKGROUND_CONTEXT))?.item).toMatchObject({
    origin: 'memory',
    sourceRepo: root,
    sandboxed: true,
    readOnly: [root, `${root}.worktrees`],
  });

  expectReviewNeverSplits(prompts);

  const found = await createChatSearch(
    () => app.harness,
    () => app.root,
  )('hello review verdict', app.root.id, BACKGROUND_CONTEXT, 20);

  expect(found.length).toBeGreaterThan(0);
  expect(found.map((match) => match.key)).not.toContain(key);

  const isFound = createChatFinder(
    () => app.harness,
    () => app.root,
  );

  expect(await isFound(found[0]?.key ?? '', BACKGROUND_CONTEXT)).toBe(true);
  expect(await isFound(key, BACKGROUND_CONTEXT)).toBe(false);

  const marked = await ask('What now?', root);

  expect(marked).toContain(`possibly outdated. Check before relying on it.) ${STALE}`);
  expect(marked).not.toContain('No script is named');

  expect((await app.memory.keep({ id: root, entry: STALE })).memories.at(-1)?.entries).toEqual([
    { ...flagged, kept: true, flagged: false },
  ]);

  await app.memory.changeEntry({ id: root, entry: STALE, text: 'Tests run with bun test.' });
  expect(await entries()).toEqual([{ text: 'Tests run with bun test.', flagged: false }]);

  await app.memory.changeEntry({ id: root, text: 'Lint with oxlint.' });
  await app.memory.changeEntry({ id: root, entry: 'Tests run with bun test.' });
  expect(await entries()).toEqual([{ text: 'Lint with oxlint.', flagged: false }]);
  await expect(app.memory.changeEntry({ id: root, entry: STALE })).rejects.toThrow(
    'That entry changed since this page read it.',
  );
  await expect(app.memory.changeEntry({ id: '/elsewhere', text: 'x' })).rejects.toThrow(
    'Choose one of your memories.',
  );
});

test('stored review settings or runs that no longer fit leave the memory page working', async () => {
  const { app } = await openMemoryApp();

  const good = {
    at: '2026-11-29T03:00:00.000Z',
    outcome: 'skipped' as const,
    checked: 0,
    flagged: 0,
  };

  await app.harness.commit(async (tx) => {
    const state = await tx.doc(MemoryDoc, app.root.id);
    const bad = { ...good, checked: 1 };

    Reflect.set(bad, 'outcome', 'exploded');
    state.review.settings = { enabled: true, time: '25:99', timeZone: 'UTC' };
    state.review.runs = [bad, good];
  }, BACKGROUND_CONTEXT);

  const { review } = await app.memory.overview();

  expect(review.runs).toEqual([good]);
  expect(review.settings.enabled).toBe(false);
});
