import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { InboxDoc, MemoryStorage } from '@earendil-works/pi-durable';
import { SEND_ENTRY, SendEntrySchema } from '@visor/shared/composer/send-notes';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSettingsRepository } from '~/server/settings/repository';
import { BoardDoc } from '~/server/workflow/documents';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-agent-mentions-'));
  const project = join(root, 'project');
  const global = join(root, 'global');
  const local = join(project, '.pi', 'agents');

  await mkdir(local, { recursive: true });
  await mkdir(join(project, '.git'));
  await mkdir(global);
  await writeFile(join(global, 'Coder.md'), '---\ndescription: Implement changes\n---\nCode.');
  await writeFile(
    join(global, 'Reviewer.md'),
    '---\ndescription: Global review\nmodel: unavailable/front-matter\n---\nReview.',
  );
  await writeFile(join(global, 'Hidden.md'), '---\nenabled: false\n---\nHidden.');
  await writeFile(join(local, 'Project.md'), '---\ndescription: Project checks\n---\nCheck.');
  await writeFile(join(local, 'Reviewer.md'), '---\ndescription: Project review\n---\nReview.');

  // A profile of the test's own, so a definition written there reaches no other test.
  const config = loadConfig({
    JIRA_WORKSPACE: project,
    AGENTS_ROOT: global,
    VISOR_DATABASE: join(root, 'profile', 'state.sqlite'),
  });

  const owner = await createAuthFixture(config.origin);
  const settings = await createSettingsRepository(owner.store);
  const initial = await settings.read();

  await settings.update({
    revision: initial.revision,
    settings: { ...initial.settings, jiraProjects: { PROJ: [project] }, agentsRoot: global },
  });

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    settings,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(root, { recursive: true, force: true });
  });

  const request = (path: string, body?: object, cookie?: string) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Host: new URL(config.origin).host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );

  const signedIn = await request('/api/auth/sign-in', owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected a session cookie.');

  const read = (path: string) => request(path, undefined, cookie);
  const send = (path: string, body: object) => request(path, body, cookie);

  return { app, root, project, settings, request, read, send };
};

const writeProfileAgent = async (root: string, name: string, description: string) => {
  await mkdir(join(root, 'profile', 'agents'), { recursive: true });
  await writeFile(
    join(root, 'profile', 'agents', `${name}.md`),
    `---\ndescription: ${description}\n---\nHelp.`,
  );
};

// Read what the model actually receives, including an input waiting at the next boundary.
const modelText = async (app: Application, key: string) =>
  app.harness.commit(async (tx) => {
    const id = (await tx.doc(BoardDoc, app.root.id)).tickets[key];
    const entries = await tx.scanEntries({ conversationId: id, order: 'ascending' }, 1000);
    const inbox = await tx.doc(InboxDoc, id);

    const contents = [
      ...entries.items.flatMap(
        (entry) =>
          entry.model?.flatMap((message) => (message.role === 'user' ? [message.content] : [])) ??
          [],
      ),
      ...inbox.items.flatMap((item) => (item.mode !== 'write' ? [item.content] : [])),
    ];

    return contents
      .map((content) =>
        typeof content === 'string'
          ? content
          : content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n'),
      )
      .join('\n');
  }, BACKGROUND_CONTEXT);

const delegateCalls = (text: string): unknown[] =>
  [...text.matchAll(/Call hand_off with (\{.*?\}), choosing the role/g)].map(([, call = '']) =>
    JSON.parse(call),
  );

test('reads global and overridden project agents for chats and tickets, and applies directory saves live', async () => {
  const f = await fixture();

  expect((await f.request('/api/agent-definitions')).status).toBe(401);

  const global = await (await f.read('/api/agent-definitions')).json();

  expect(global).toEqual([
    { name: 'Coder', description: 'Implement changes', source: 'global' },
    {
      name: 'Reviewer',
      description: 'Global review',
      source: 'global',
      model: 'unavailable/front-matter',
    },
  ]);

  const project = await (
    await f.read(`/api/agent-definitions?project=${encodeURIComponent(f.project)}`)
  ).json();

  expect(project).toEqual([
    global[0],
    { name: 'Project', description: 'Project checks', source: 'project' },
    { name: 'Reviewer', description: 'Project review', source: 'project' },
  ]);
  expect((await f.read('/api/agent-definitions?project=/unavailable')).status).toBe(400);

  const chat = await f.app.chats.createChat({ content: 'Hello', mode: 'folder' });

  const projectChat = await f.app.chats.createChat({
    content: 'Hello',
    mode: 'folder',
    folder: f.project,
  });

  await f.app.jira.createTicket({ key: 'PROJ-1', summary: 'Fixture', description: '' });
  expect(await (await f.read(`/api/tickets/${chat.key}/agent-definitions`)).json()).toEqual(global);
  expect(await (await f.read(`/api/tickets/${projectChat.key}/agent-definitions`)).json()).toEqual(
    project,
  );
  expect(await (await f.read('/api/tickets/PROJ-1/agent-definitions')).json()).toEqual(project);
  expect((await f.read('/api/tickets/PROJ-999/agent-definitions')).status).toBe(404);

  const replacement = join(f.root, 'replacement');

  await mkdir(replacement);
  await writeFile(join(replacement, 'Fresh.md'), '---\ndescription: Fresh helper\n---\nHelp.');

  const saved = await f.settings.read();

  const updated = await f.settings.update({
    revision: saved.revision,
    settings: { ...saved.settings, agentsRoot: replacement },
  });

  expect(updated.restartRequired).toBe(false);
  expect(await (await f.read(`/api/tickets/${chat.key}/agent-definitions`)).json()).toEqual([
    { name: 'Fresh', description: 'Fresh helper', source: 'global' },
  ]);
});

test("reads the profile's agents directory beside the Agents directory, and prefers it", async () => {
  const f = await fixture();

  await writeProfileAgent(f.root, 'Scout', 'Visor scout');
  await writeProfileAgent(f.root, 'Coder', 'Visor coder');
  expect(await (await f.read('/api/agent-definitions')).json()).toEqual([
    { name: 'Coder', description: 'Visor coder', source: 'global' },
    {
      name: 'Reviewer',
      description: 'Global review',
      source: 'global',
      model: 'unavailable/front-matter',
    },
    { name: 'Scout', description: 'Visor scout', source: 'global' },
  ]);
});

test('delivers a leading definition as a background delegate instruction with the model override, including first messages', async () => {
  const f = await fixture();
  const content = '@Reviewer review the auth changes with @fixture/fixture:high';

  const models = [
    { provider: 'fixture', modelId: 'fixture', name: 'Fixture', thinkingLevel: 'high' },
  ];

  const created = await f.send('/api/chats', {
    content,
    mode: 'folder',
    mentions: { models, agents: [] },
  });

  expect(created.status).toBe(201);

  const chat = await created.json();
  const first = await modelText(f.app, chat.key);

  const instruction = {
    action: 'subagent',
    agent: 'Reviewer',
    prompt: 'review the auth changes with @fixture/fixture:high',
    background: true,
    model: 'fixture/fixture:high',
  };

  expect(delegateCalls(first)).toEqual([instruction]);
  expect(first).not.toContain('[switch]');

  const snapshot = await f.app.conversations.snapshot(chat.key);

  expect(snapshot.messages[0]?.text).toBe(content);
  expect(snapshot.messages[0]?.sendOutcome).toEqual({ ids: [] });

  const entry = await f.app.harness.commit(async (tx) => {
    const id = (await tx.doc(BoardDoc, f.app.root.id)).tickets[chat.key];

    return (await tx.scanEntries({ conversationId: id }, 100)).items.find(
      (entry) => entry.kind === SEND_ENTRY,
    );
  }, BACKGROUND_CONTEXT);

  expect(SendEntrySchema.parse(entry?.data).messages[0]?.note?.delegate).toEqual({
    agent: 'Reviewer',
    assignment: 'review the auth changes with @fixture/fixture:high',
    model: 'fixture/fixture:high',
  });

  const send = async (text: string) => {
    expect(
      (
        await f.send(`/api/tickets/${chat.key}/messages`, {
          content: text,
          requestId: crypto.randomUUID(),
          mentions: { models, agents: [] },
        })
      ).status,
    ).toBe(202);

    return modelText(f.app, chat.key);
  };

  const general = await f.app.chats.createChat({
    content: '@subagent inspect the tests',
    mode: 'folder',
  });

  const generalText = await modelText(f.app, general.key);

  expect(delegateCalls(generalText)).toEqual([
    { action: 'subagent', prompt: 'inspect the tests', background: true },
  ]);

  const reference = await f.app.chats.createChat({
    content: 'Ask @Reviewer about the plan',
    mode: 'folder',
  });

  const referenceText = await modelText(f.app, reference.key);

  expect(referenceText).toContain('[definition] "Reviewer"');
  expect(referenceText).not.toContain('[delegate]');
  expect(delegateCalls(await send('@Reviewer review again')).at(-1)).toEqual({
    action: 'subagent',
    agent: 'Reviewer',
    prompt: 'review again',
    background: true,
    model: 'fixture/fixture:high',
  });
  expect(delegateCalls(await send('@subagent inspect the tests')).at(-1)).toEqual({
    action: 'subagent',
    prompt: 'inspect the tests',
    background: true,
    model: 'fixture/fixture:high',
  });
});
