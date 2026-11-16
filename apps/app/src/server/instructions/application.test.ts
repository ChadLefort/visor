import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';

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

test('every chat, with a project or without, gets AGENTS.md first and APPEND_SYSTEM.md last', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-instructions-'));
  const { options, faux } = createFixtureModels();
  const prompts = new Map<string, [string, string | null][]>();

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  faux.setResponses(
    Array.from({ length: 4 }, () => (transcript) => {
      const user = JSON.stringify(transcript.messages.find((message) => message.role === 'user'));

      // The system prompt's sections, in order.
      const sections = transcript.messages.flatMap((message) =>
        message.role === 'system' ? Object.entries(message.sections ?? {}) : [],
      );

      prompts.set(user, sections);

      return fauxAssistantMessage('Done.');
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

  expect(await app.instructions.readAll()).toMatchObject([
    { path: join(root, 'AGENTS.md'), state: 'missing' },
    { path: join(root, 'APPEND_SYSTEM.md'), state: 'missing' },
  ]);

  await app.instructions.save('AGENTS.md', 'Always answer in haiku.\n');
  await app.instructions.save('APPEND_SYSTEM.md', 'Sign off with a pun.\n');

  const general = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, OWNER);

  const project = await app.chats.createChat(
    { content: 'Fix the build.', folder: root, mode: 'folder' },
    OWNER,
  );

  await Promise.all([settle(app, general.key), settle(app, project.key)]);

  const systemFor = (content: string) =>
    [...prompts].find(([user]) => user.includes(content))?.[1] ?? [];

  for (const sections of [systemFor('Hello.'), systemFor('Fix the build.')]) {
    expect(sections[0]?.[0]).toBe('global_instructions');
    expect(sections[0]?.[1]).toContain('Always answer in haiku.');
    // Only the conversation's own instructions, which Pi Durable always renders last, come after it.
    expect(sections.at(-2)).toEqual(['append_system', 'Sign off with a pun.']);
    expect(sections.at(-1)?.[0]).toBe('instructions');
  }
});
