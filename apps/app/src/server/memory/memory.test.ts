import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';

import { parseMemoryChange } from '@/server/memory/files';
import type { Application } from '@/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { BoardDoc } from '@/server/workflow/documents';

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

// Each chat asks to remember something, then answers once the tool reports back.
const openMemoryApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-memory-'));
  const { options, faux } = createFixtureModels();
  const prompts: { chat: string; system: string }[] = [];
  const results: string[] = [];

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  faux.setResponses(
    Array.from({ length: 20 }, () => (transcript) => {
      const system = transcript.messages.filter((message) => message.role === 'system');
      const last = transcript.messages.at(-1);

      prompts.push({
        chat: JSON.stringify(transcript.messages.find((message) => message.role === 'user')),
        system: JSON.stringify(system),
      });

      if (last?.role === 'toolResult') {
        results.push(JSON.stringify(last.content));

        return fauxAssistantMessage('Noted.');
      }

      return fauxAssistantMessage(
        fauxToolCall('memory', { action: 'add', file: 'user', entry: 'Their dog is named Fig.' }),
        { stopReason: 'toolUse' },
      );
    }),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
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

test('chats without a project get the persona and memory, and project chats never do', async () => {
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
  expect(results.at(-1)).toContain('Tool memory is not available');
});
