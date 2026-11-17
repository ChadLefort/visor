import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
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

test('every chat, with a project or without, gets AGENTS.md first', async () => {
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
  ]);

  await app.instructions.save('AGENTS.md', 'Always answer in haiku.\n');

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
    // The conversation's own instructions, which Pi Durable always renders last.
    expect(sections.at(-1)?.[0]).toBe('instructions');
  }
});

test("a project's AGENTS.md is in every conversation there, and a folder's joins once a file under it is read", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-instructions-'));
  const { options, faux } = createFixtureModels();
  const requests: { sections: [string, string | null][]; all: string }[] = [];

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;
  await mkdir(join(root, 'packages', 'ui'), { recursive: true });
  await writeFile(join(root, 'AGENTS.md'), 'ROOT-RULES\n');
  await writeFile(join(root, 'packages', 'ui', 'AGENTS.md'), 'UI-RULES\n');
  await writeFile(join(root, 'packages', 'ui', 'button.ts'), 'export const button = 1;\n');

  type Respond = Extract<
    Parameters<typeof faux.setResponses>[0][number],
    (...parameters: never[]) => unknown
  >;

  const seen = (transcript: Parameters<Respond>[0]) => {
    requests.push({
      sections: transcript.messages.flatMap((message) =>
        message.role === 'system' ? Object.entries(message.sections ?? {}) : [],
      ),
      all: JSON.stringify(transcript.messages),
    });
  };

  faux.setResponses([
    (transcript) => {
      seen(transcript);

      return fauxAssistantMessage(fauxToolCall('read', { path: 'packages/ui/button.ts' }), {
        stopReason: 'toolUse',
      });
    },
    (transcript) => {
      seen(transcript);

      return fauxAssistantMessage('Done.');
    },
  ]);

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'profile', 'state.sqlite'),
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

  const chat = await app.chats.createChat(
    { content: 'Fix the button.', folder: root, mode: 'folder' },
    OWNER,
  );

  await settle(app, chat.key);
  expect(requests).toHaveLength(2);
  expect(requests[0]?.all).toContain('ROOT-RULES');
  expect(requests[0]?.all).not.toContain('UI-RULES');
  expect(requests[1]?.all).toContain('UI-RULES');

  const [first, second] = requests.map(({ sections }) => sections.map(([key]) => key));

  // The project's own come first, with the folders' place held from the start, so the folder's
  // file arrives as that one section rather than every section again.
  expect(first?.slice(0, 2)).toEqual(['project_instructions', 'folder_instructions']);
  expect(second?.slice(first?.length)).toEqual(['folder_instructions']);
  expect(requests[1]?.sections.at(-1)?.[1]).toContain('From packages/ui/AGENTS.md:\n\nUI-RULES');

  // Both count toward the context the composer breaks down, under Instructions.
  const burden = await app.conversations.contextBurden(chat.key);
  const counted = burden.parts.find((part) => part.label === 'Instructions')?.items ?? [];

  expect(counted.map((item) => item.label)).toEqual(
    expect.arrayContaining(['Project AGENTS.md', 'Folder AGENTS.md']),
  );
});

test("a subagent gets the project's instructions too, working in the same folder", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-instructions-'));
  const { options, faux } = createFixtureModels();
  const requests: string[] = [];

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;
  await writeFile(join(root, 'AGENTS.md'), 'ROOT-RULES\n');

  const answers = [
    fauxAssistantMessage(
      fauxToolCall('delegate', { role: 'investigator', assignment: 'Look around.' }),
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage('Nothing to report.'),
    fauxAssistantMessage('Done.'),
  ];

  faux.setResponses(
    answers.map((answer) => (transcript) => {
      requests.push(JSON.stringify(transcript.messages));

      return answer;
    }),
  );

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'profile', 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const chat = await app.chats.createChat(
    { content: 'Fix the build.', folder: root, mode: 'folder' },
    OWNER,
  );

  await settle(app, chat.key);

  const subagent = requests.find((request) => request.includes('You are a subagent'));

  expect(requests).toHaveLength(3);
  expect(subagent).toContain('Look around.');
  expect(subagent).toContain('ROOT-RULES');
});
